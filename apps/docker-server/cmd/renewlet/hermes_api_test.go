package main

// Hermes API 测试保护专用 rlh_ 凭据、hash 存储、写入幂等和已移除旧 Public API 路由的边界。
import (
	"net/http"
	"strings"
	"testing"
)

func TestHermesTokenAndTransactionLifecycle(t *testing.T) {
	app := newSchemaTestApp(t)
	if err := ensureSchema(app); err != nil {
		t.Fatal(err)
	}
	registerRecordHooks(app)
	user, sessionToken := createRouteTestUser(t, app, "hermes-api")
	subscription := createRouteTestSubscription(t, app, user.Id, map[string]interface{}{
		"name": "Example Subscription",
	})

	invalidCreate := serveTestRequest(t, app, http.MethodPost, "/api/app/hermes-tokens", `{"name":"Hermes","plainToken":"leak"}`, sessionToken)
	if invalidCreate.Code != http.StatusBadRequest {
		t.Fatalf("expected strict credential body, got %d: %s", invalidCreate.Code, invalidCreate.Body.String())
	}

	create := serveTestRequest(t, app, http.MethodPost, "/api/app/hermes-tokens", `{"name":" Studio Hermes "}`, sessionToken)
	if create.Code != http.StatusCreated {
		t.Fatalf("expected credential create 201, got %d: %s", create.Code, create.Body.String())
	}
	created := decodeAPISuccessDataForTest[apiTokenCreateResponse](t, create.Body.Bytes())
	if !strings.HasPrefix(created.PlainToken, "rlh_") || !publicAPITokenRe.MatchString(created.PlainToken) {
		t.Fatalf("unexpected Hermes credential shape: %q", created.PlainToken)
	}
	stored, err := app.FindRecordById("api_tokens", created.Token.ID)
	if err != nil {
		t.Fatal(err)
	}
	if stored.GetString("tokenHash") == created.PlainToken || stored.GetString("tokenHash") == "" {
		t.Fatal("credential must be stored as a nonempty hash")
	}
	if got := strings.Join(apiTokenScopesOrEmpty(stored.Get("scopes")), ","); got != "transactions:read,transactions:write,subscriptions:read,subscriptions:write" {
		t.Fatalf("unexpected Hermes scopes: %s", got)
	}

	list := serveTestRequest(t, app, http.MethodGet, "/api/app/hermes-tokens", "", sessionToken)
	if list.Code != http.StatusOK || strings.Contains(list.Body.String(), created.PlainToken) || strings.Contains(list.Body.String(), stored.GetString("tokenHash")) {
		t.Fatalf("credential list leaked secret material: %d %s", list.Code, list.Body.String())
	}

	bearer := "Bearer " + created.PlainToken
	subscriptions := serveTestRequest(t, app, http.MethodGet, "/api/hermes/v1/subscriptions?query=Example", "", bearer)
	if subscriptions.Code != http.StatusOK || !strings.Contains(subscriptions.Body.String(), subscription.Id) || !strings.Contains(subscriptions.Body.String(), `"name":"Example Subscription"`) {
		t.Fatalf("expected minimal subscription candidate, got %d: %s", subscriptions.Code, subscriptions.Body.String())
	}
	for _, privateField := range []string{`"notes"`, `"website"`, `"tags"`} {
		if strings.Contains(subscriptions.Body.String(), privateField) {
			t.Fatalf("subscription candidate leaked %s: %s", privateField, subscriptions.Body.String())
		}
	}

	subscriptionCreate := serveTestRequest(t, app, http.MethodPost, "/api/hermes/v1/subscriptions", `{"name":"Hermes Managed","price":"29.90","currency":"CNY","billingCycle":"monthly","category":"software","nextBillingDate":"2026-09-01"}`, bearer)
	if subscriptionCreate.Code != http.StatusCreated {
		t.Fatalf("expected Hermes subscription create 201, got %d: %s", subscriptionCreate.Code, subscriptionCreate.Body.String())
	}
	managedSubscription := decodeAPISuccessDataForTest[subscriptionResponse](t, subscriptionCreate.Body.Bytes()).Subscription
	managedID, _ := managedSubscription["id"].(string)
	if managedID == "" || managedSubscription["autoRenew"] != false || managedSubscription["pinned"] != false {
		t.Fatalf("unexpected Hermes subscription defaults: %#v", managedSubscription)
	}
	subscriptionUpdate := serveTestRequest(t, app, http.MethodPatch, "/api/hermes/v1/subscriptions/"+managedID, `{"price":"39.90","status":"paused"}`, bearer)
	if subscriptionUpdate.Code != http.StatusOK || !strings.Contains(subscriptionUpdate.Body.String(), `"price":"39.9"`) || !strings.Contains(subscriptionUpdate.Body.String(), `"status":"paused"`) {
		t.Fatalf("expected Hermes subscription update, got %d: %s", subscriptionUpdate.Code, subscriptionUpdate.Body.String())
	}
	otherUser, _ := createRouteTestUser(t, app, "hermes-api-other")
	otherSubscription := createRouteTestSubscription(t, app, otherUser.Id, map[string]interface{}{"name": "Other Owner"})
	otherOwnerUpdate := serveTestRequest(t, app, http.MethodPatch, "/api/hermes/v1/subscriptions/"+otherSubscription.Id, `{"price":"1"}`, bearer)
	if otherOwnerUpdate.Code != http.StatusNotFound {
		t.Fatalf("Hermes must not update another owner's subscription, got %d: %s", otherOwnerUpdate.Code, otherOwnerUpdate.Body.String())
	}
	payload := `{"type":"expense","amount":"19.90","currency":"CNY","occurredAt":"2026-08-09T12:00:00Z","category":"software","merchant":"Example","subscriptionId":"` + subscription.Id + `","tags":["agent"],"idempotencyKey":"msg:test:1"}`
	transactionCreate := serveTestRequest(t, app, http.MethodPost, "/api/hermes/v1/transactions", payload, bearer)
	if transactionCreate.Code != http.StatusCreated {
		t.Fatalf("expected transaction create 201, got %d: %s", transactionCreate.Code, transactionCreate.Body.String())
	}
	transaction := decodeAPISuccessDataForTest[transactionResponse](t, transactionCreate.Body.Bytes()).Transaction
	transactionID, _ := transaction["id"].(string)
	if transactionID == "" || transaction["source"] != "hermes" {
		t.Fatalf("unexpected Hermes transaction: %#v", transaction)
	}

	idempotent := serveTestRequest(t, app, http.MethodPost, "/api/hermes/v1/transactions", payload, bearer)
	if idempotent.Code != http.StatusOK {
		t.Fatalf("expected idempotent replay 200, got %d: %s", idempotent.Code, idempotent.Body.String())
	}
	replayed := decodeAPISuccessDataForTest[transactionResponse](t, idempotent.Body.Bytes()).Transaction
	if replayed["id"] != transactionID {
		t.Fatalf("idempotent replay created another transaction: %#v", replayed)
	}

	transactions := serveTestRequest(t, app, http.MethodGet, "/api/hermes/v1/transactions", "", bearer)
	if transactions.Code != http.StatusOK || !strings.Contains(transactions.Body.String(), transactionID) {
		t.Fatalf("expected transaction list to contain created item, got %d: %s", transactions.Code, transactions.Body.String())
	}
	linked := serveTestRequest(t, app, http.MethodGet, "/api/app/transactions?subscriptionId="+subscription.Id, "", sessionToken)
	if linked.Code != http.StatusOK || !strings.Contains(linked.Body.String(), transactionID) || !strings.Contains(linked.Body.String(), `"total":1`) {
		t.Fatalf("expected authenticated subscription filter to return the linked charge, got %d: %s", linked.Code, linked.Body.String())
	}

	removedRoute := serveTestRequest(t, app, http.MethodGet, "/api/public/v1/me", "", bearer)
	if removedRoute.Code == http.StatusOK {
		t.Fatalf("removed Public API route unexpectedly remained active: %s", removedRoute.Body.String())
	}

	deletedTransaction := serveTestRequest(t, app, http.MethodDelete, "/api/hermes/v1/transactions/"+transactionID, "", bearer)
	if deletedTransaction.Code != http.StatusOK {
		t.Fatalf("expected transaction delete 200, got %d: %s", deletedTransaction.Code, deletedTransaction.Body.String())
	}
	deletedSubscription := serveTestRequest(t, app, http.MethodDelete, "/api/hermes/v1/subscriptions/"+managedID, "", bearer)
	if deletedSubscription.Code != http.StatusOK {
		t.Fatalf("expected subscription delete 200, got %d: %s", deletedSubscription.Code, deletedSubscription.Body.String())
	}
	deletedToken := serveTestRequest(t, app, http.MethodDelete, "/api/app/hermes-tokens/"+created.Token.ID, "", sessionToken)
	if deletedToken.Code != http.StatusOK {
		t.Fatalf("expected credential delete 200, got %d: %s", deletedToken.Code, deletedToken.Body.String())
	}
	unauthorized := serveTestRequest(t, app, http.MethodGet, "/api/hermes/v1/transactions", "", bearer)
	if unauthorized.Code != http.StatusUnauthorized {
		t.Fatalf("deleted credential must be rejected, got %d: %s", unauthorized.Code, unauthorized.Body.String())
	}
	unauthorizedSubscription := serveTestRequest(t, app, http.MethodGet, "/api/hermes/v1/subscriptions", "", bearer)
	if unauthorizedSubscription.Code != http.StatusUnauthorized {
		t.Fatalf("deleted credential must reject subscription routes, got %d: %s", unauthorizedSubscription.Code, unauthorizedSubscription.Body.String())
	}
	if _, err := app.FindRecordById("users", user.Id); err != nil {
		t.Fatal(err)
	}
}
