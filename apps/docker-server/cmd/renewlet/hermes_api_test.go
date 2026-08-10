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
	if got := strings.Join(apiTokenScopesOrEmpty(stored.Get("scopes")), ","); got != "transactions:read,transactions:write" {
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
	deletedToken := serveTestRequest(t, app, http.MethodDelete, "/api/app/hermes-tokens/"+created.Token.ID, "", sessionToken)
	if deletedToken.Code != http.StatusOK {
		t.Fatalf("expected credential delete 200, got %d: %s", deletedToken.Code, deletedToken.Body.String())
	}
	unauthorized := serveTestRequest(t, app, http.MethodGet, "/api/hermes/v1/transactions", "", bearer)
	if unauthorized.Code != http.StatusUnauthorized {
		t.Fatalf("deleted credential must be rejected, got %d: %s", unauthorized.Code, unauthorized.Body.String())
	}
	if _, err := app.FindRecordById("users", user.Id); err != nil {
		t.Fatal(err)
	}
}
