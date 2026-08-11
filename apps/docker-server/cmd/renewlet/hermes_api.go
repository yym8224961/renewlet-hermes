package main

// hermes_api.go 是赫妹唯一的外部写入边界。它只接受 rlh_ 凭据和显式账本 scope，
// 不复用浏览器 session，也不恢复已移除的通用 OpenAPI 订阅读取能力。
import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

const (
	hermesTransactionsReadScope   = "transactions:read"
	hermesTransactionsWriteScope  = "transactions:write"
	hermesSubscriptionsReadScope  = "subscriptions:read"
	hermesSubscriptionsWriteScope = "subscriptions:write"
)

type hermesTransactionCreateRequest struct {
	Type           string   `json:"type"`
	Amount         string   `json:"amount"`
	Currency       string   `json:"currency"`
	OccurredAt     string   `json:"occurredAt"`
	Category       string   `json:"category"`
	Merchant       *string  `json:"merchant"`
	PaymentMethod  *string  `json:"paymentMethod"`
	SubscriptionID *string  `json:"subscriptionId"`
	Note           *string  `json:"note"`
	Tags           []string `json:"tags"`
	SourceRef      *string  `json:"sourceRef"`
	IdempotencyKey string   `json:"idempotencyKey"`
}

type hermesSubscriptionOption struct {
	ID              string  `json:"id"`
	Name            string  `json:"name"`
	Price           string  `json:"price"`
	Currency        string  `json:"currency"`
	PaymentMethod   *string `json:"paymentMethod"`
	NextBillingDate string  `json:"nextBillingDate"`
	Status          string  `json:"status"`
}

type hermesSubscriptionOptionsResponse struct {
	Subscriptions []hermesSubscriptionOption `json:"subscriptions"`
}

// Hermes 的订阅写入面刻意小于网页表单；展示、提醒、分摊和扩展元数据由服务端安全默认值接管。
type hermesSubscriptionWriteRequest struct {
	Name             optionalJSONField[string]   `json:"name"`
	Price            optionalJSONField[string]   `json:"price"`
	Currency         optionalJSONField[string]   `json:"currency"`
	BillingCycle     optionalJSONField[string]   `json:"billingCycle"`
	CustomDays       optionalJSONField[int]      `json:"customDays"`
	CustomCycleUnit  optionalJSONField[string]   `json:"customCycleUnit"`
	OneTimeTermCount optionalJSONField[int]      `json:"oneTimeTermCount"`
	OneTimeTermUnit  optionalJSONField[string]   `json:"oneTimeTermUnit"`
	Category         optionalJSONField[string]   `json:"category"`
	Status           optionalJSONField[string]   `json:"status"`
	PaymentMethod    optionalJSONField[string]   `json:"paymentMethod"`
	StartDate        optionalJSONField[string]   `json:"startDate"`
	NextBillingDate  optionalJSONField[string]   `json:"nextBillingDate"`
	AutoRenew        optionalJSONField[bool]     `json:"autoRenew"`
	Notes            optionalJSONField[string]   `json:"notes"`
	Tags             optionalJSONField[[]string] `json:"tags"`
}

func (r hermesSubscriptionWriteRequest) hasChanges() bool {
	return r.Name.Set || r.Price.Set || r.Currency.Set || r.BillingCycle.Set || r.CustomDays.Set ||
		r.CustomCycleUnit.Set || r.OneTimeTermCount.Set || r.OneTimeTermUnit.Set || r.Category.Set ||
		r.Status.Set || r.PaymentMethod.Set || r.StartDate.Set || r.NextBillingDate.Set || r.AutoRenew.Set ||
		r.Notes.Set || r.Tags.Set
}

func (r hermesSubscriptionWriteRequest) storageBody(create bool) subscriptionWriteRequest {
	body := subscriptionWriteRequest{
		Name: r.Name, Price: r.Price, Currency: r.Currency, BillingCycle: r.BillingCycle,
		CustomDays: r.CustomDays, CustomCycleUnit: r.CustomCycleUnit,
		OneTimeTermCount: r.OneTimeTermCount, OneTimeTermUnit: r.OneTimeTermUnit,
		Category: r.Category, Status: r.Status, PaymentMethod: r.PaymentMethod,
		StartDate: r.StartDate, NextBillingDate: r.NextBillingDate, AutoRenew: r.AutoRenew,
		Notes: r.Notes, Tags: r.Tags,
	}
	if !create {
		return body
	}
	body.Pinned = optionalJSONField[bool]{Set: true, Value: false}
	body.PublicHidden = optionalJSONField[bool]{Set: true, Value: false}
	body.AutoCalculateNextBillingDate = optionalJSONField[bool]{Set: true, Value: false}
	body.ReminderDays = optionalJSONField[int]{Set: true, Value: -1}
	body.RepeatReminderEnabled = optionalJSONField[bool]{Set: true, Value: false}
	body.RepeatReminderInterval = optionalJSONField[string]{Set: true, Value: "1h"}
	body.RepeatReminderWindow = optionalJSONField[string]{Set: true, Value: "72h"}
	body.CostSharing = optionalJSONField[map[string]interface{}]{Set: true, Null: true}
	body.Extra = optionalJSONField[map[string]interface{}]{Set: true, Value: map[string]interface{}{}}
	if !body.Status.Set {
		body.Status = optionalJSONField[string]{Set: true, Value: "active"}
	}
	if !body.AutoRenew.Set {
		body.AutoRenew = optionalJSONField[bool]{Set: true, Value: false}
	}
	if !body.Tags.Set {
		body.Tags = optionalJSONField[[]string]{Set: true, Value: []string{}}
	}
	return body
}

func apiTokenHasScope(scopes []string, required string) bool {
	for _, scope := range scopes {
		if scope == required {
			return true
		}
	}
	return false
}

func authenticateHermesRequest(app core.App, e *core.RequestEvent, required string) (string, error) {
	token := bearerTokenFromRequest(e.Request)
	if !publicAPITokenRe.MatchString(token) {
		return "", sql.ErrNoRows
	}
	record, err := app.FindFirstRecordByFilter("api_tokens", "tokenHash = {:tokenHash}", dbx.Params{"tokenHash": hashPublicAPIToken(token)})
	if err != nil {
		return "", sql.ErrNoRows
	}
	scopes, err := apiTokenScopesFromValue(record.Get("scopes"))
	if err != nil || !apiTokenHasScope(scopes, required) {
		return "", sql.ErrNoRows
	}
	userID := record.GetString("user")
	user, err := app.FindRecordById("users", userID)
	if err != nil || user.GetBool("banned") {
		return "", sql.ErrNoRows
	}
	now := time.Now().UTC()
	if shouldTouchAuditTimestamp(record.GetString("lastUsedAt"), now) {
		record.Set("lastUsedAt", now.Format(time.RFC3339Nano))
		if err := app.Save(record); err != nil {
			return "", err
		}
	}
	return userID, nil
}

func hermesAuthError(e *core.RequestEvent, err error) error {
	setPublicAPIHeaders(e.Response.Header())
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return e.InternalServerError(serverText(requestLocale(e.Request), "common.internalError"), err)
	}
	return apiErrorJSON(e, http.StatusUnauthorized, "HERMES_UNAUTHORIZED", serverText(requestLocale(e.Request), "auth.loginRequired"), nil)
}

func handleHermesSubscriptionOptions(app core.App, e *core.RequestEvent) error {
	userID, err := authenticateHermesRequest(app, e, hermesSubscriptionsReadScope)
	if err != nil {
		return hermesAuthError(e, err)
	}
	limit := 20
	if value := strings.TrimSpace(e.Request.URL.Query().Get("limit")); value != "" {
		parsed, parseErr := strconv.Atoi(value)
		if parseErr != nil || parsed < 1 || parsed > 50 {
			return e.BadRequestError("INVALID_LIMIT", parseErr)
		}
		limit = parsed
	}
	query := strings.TrimSpace(e.Request.URL.Query().Get("query"))
	if len([]rune(query)) > 120 {
		return e.BadRequestError("INVALID_QUERY", nil)
	}
	filter := "user = {:user}"
	params := dbx.Params{"user": userID}
	if query != "" {
		filter += " && name ~ {:query}"
		params["query"] = query
	}
	rows, err := app.FindRecordsByFilter("subscriptions", filter, "-pinned,name,id", limit, 0, params)
	if err != nil {
		return e.InternalServerError("SUBSCRIPTIONS_LIST_FAILED", err)
	}
	items := make([]hermesSubscriptionOption, 0, len(rows))
	for _, row := range rows {
		items = append(items, hermesSubscriptionOption{
			ID:              row.Id,
			Name:            row.GetString("name"),
			Price:           row.GetString("price"),
			Currency:        row.GetString("currency"),
			PaymentMethod:   optionalRecordString(row, "paymentMethod"),
			NextBillingDate: row.GetString("nextBillingDate"),
			Status:          row.GetString("status"),
		})
	}
	setPublicAPIHeaders(e.Response.Header())
	return apiSuccessJSON(e, http.StatusOK, hermesSubscriptionOptionsResponse{Subscriptions: items})
}

func handleHermesSubscriptionCreate(app core.App, e *core.RequestEvent) error {
	userID, err := authenticateHermesRequest(app, e, hermesSubscriptionsWriteScope)
	if err != nil {
		return hermesAuthError(e, err)
	}
	input, err := decodeStrictJSON[hermesSubscriptionWriteRequest](e.Request, requestLocale(e.Request))
	if err != nil {
		return e.BadRequestError("INVALID_SUBSCRIPTION", err)
	}
	record, err := createSubscriptionForUser(app, userID, input.storageBody(true))
	if err != nil {
		return e.BadRequestError("SUBSCRIPTION_CREATE_FAILED", err)
	}
	setPublicAPIHeaders(e.Response.Header())
	return apiSuccessJSON(e, http.StatusCreated, subscriptionResponse{Subscription: subscriptionAPIFromRecord(record)})
}

func handleHermesSubscriptionUpdate(app core.App, e *core.RequestEvent) error {
	userID, err := authenticateHermesRequest(app, e, hermesSubscriptionsWriteScope)
	if err != nil {
		return hermesAuthError(e, err)
	}
	input, err := decodeStrictJSON[hermesSubscriptionWriteRequest](e.Request, requestLocale(e.Request))
	if err != nil || !input.hasChanges() {
		return e.BadRequestError("INVALID_SUBSCRIPTION", err)
	}
	record, err := app.FindFirstRecordByFilter("subscriptions", "id = {:id} && user = {:user}", dbx.Params{
		"id": strings.TrimSpace(e.Request.PathValue("id")), "user": userID,
	})
	if err != nil {
		return e.NotFoundError("SUBSCRIPTION_NOT_FOUND", err)
	}
	if err := updateSubscriptionForUser(app, userID, record, input.storageBody(false)); err != nil {
		return e.BadRequestError("SUBSCRIPTION_UPDATE_FAILED", err)
	}
	setPublicAPIHeaders(e.Response.Header())
	return apiSuccessJSON(e, http.StatusOK, subscriptionResponse{Subscription: subscriptionAPIFromRecord(record)})
}

func handleHermesSubscriptionDelete(app core.App, e *core.RequestEvent) error {
	userID, err := authenticateHermesRequest(app, e, hermesSubscriptionsWriteScope)
	if err != nil {
		return hermesAuthError(e, err)
	}
	if err := deleteSubscriptionForUser(app, userID, e.Request.PathValue("id")); err != nil {
		return e.NotFoundError("SUBSCRIPTION_NOT_FOUND", err)
	}
	setPublicAPIHeaders(e.Response.Header())
	return apiEmptySuccessJSON(e, http.StatusOK)
}

func handleHermesTransactionsList(app core.App, e *core.RequestEvent) error {
	userID, err := authenticateHermesRequest(app, e, hermesTransactionsReadScope)
	if err != nil {
		return hermesAuthError(e, err)
	}
	limit := 50
	if value := strings.TrimSpace(e.Request.URL.Query().Get("limit")); value != "" {
		parsed, parseErr := strconv.Atoi(value)
		if parseErr != nil || parsed < 1 || parsed > 100 {
			return e.BadRequestError("INVALID_LIMIT", parseErr)
		}
		limit = parsed
	}
	rows, err := app.FindRecordsByFilter("transactions", "user = {:user}", "-occurredAt,-id", limit, 0, dbx.Params{"user": userID})
	if err != nil {
		return e.InternalServerError("TRANSACTIONS_LIST_FAILED", err)
	}
	items := make([]map[string]interface{}, 0, len(rows))
	for _, row := range rows {
		items = append(items, transactionAPIFromRecord(row))
	}
	total, err := app.CountRecords("transactions", dbx.HashExp{"user": userID})
	if err != nil {
		return e.InternalServerError("TRANSACTIONS_COUNT_FAILED", err)
	}
	setPublicAPIHeaders(e.Response.Header())
	return apiSuccessJSON(e, http.StatusOK, transactionsListResponse{Transactions: items, NextCursor: nil, Total: total})
}

func pointerValue(value *string) optionalJSONField[string] {
	if value == nil {
		return optionalJSONField[string]{}
	}
	return optionalJSONField[string]{Set: true, Value: *value}
}

func handleHermesTransactionCreate(app core.App, e *core.RequestEvent) error {
	userID, err := authenticateHermesRequest(app, e, hermesTransactionsWriteScope)
	if err != nil {
		return hermesAuthError(e, err)
	}
	input, err := decodeStrictJSON[hermesTransactionCreateRequest](e.Request, requestLocale(e.Request))
	if err != nil || strings.TrimSpace(input.IdempotencyKey) == "" {
		return e.BadRequestError("INVALID_TRANSACTION", err)
	}
	if existing, findErr := app.FindFirstRecordByFilter(
		"transactions",
		"user = {:user} && source = 'hermes' && idempotencyKey = {:key}",
		dbx.Params{"user": userID, "key": strings.TrimSpace(input.IdempotencyKey)},
	); findErr == nil && existing != nil {
		setPublicAPIHeaders(e.Response.Header())
		return apiSuccessJSON(e, http.StatusOK, transactionResponse{Transaction: transactionAPIFromRecord(existing)})
	}
	collection, err := app.FindCollectionByNameOrId("transactions")
	if err != nil {
		return e.InternalServerError("TRANSACTIONS_SCHEMA_MISSING", err)
	}
	record := core.NewRecord(collection)
	record.Set("user", userID)
	body := transactionWriteRequest{
		Type:           optionalJSONField[string]{Set: true, Value: input.Type},
		Amount:         optionalJSONField[string]{Set: true, Value: input.Amount},
		Currency:       optionalJSONField[string]{Set: true, Value: input.Currency},
		OccurredAt:     optionalJSONField[string]{Set: true, Value: input.OccurredAt},
		Category:       optionalJSONField[string]{Set: true, Value: input.Category},
		Merchant:       pointerValue(input.Merchant),
		PaymentMethod:  pointerValue(input.PaymentMethod),
		SubscriptionID: pointerValue(input.SubscriptionID),
		Note:           pointerValue(input.Note),
		Tags:           optionalJSONField[[]string]{Set: true, Value: input.Tags},
		Source:         optionalJSONField[string]{Set: true, Value: "hermes"},
		SourceRef:      pointerValue(input.SourceRef),
		IdempotencyKey: optionalJSONField[string]{Set: true, Value: input.IdempotencyKey},
	}
	if err := applyTransactionWrite(app, record, userID, body, true); err != nil {
		return e.BadRequestError("INVALID_TRANSACTION", err)
	}
	if err := app.Save(record); err != nil {
		return e.BadRequestError("TRANSACTION_CREATE_FAILED", err)
	}
	setPublicAPIHeaders(e.Response.Header())
	return apiSuccessJSON(e, http.StatusCreated, transactionResponse{Transaction: transactionAPIFromRecord(record)})
}

func handleHermesTransactionUpdate(app core.App, e *core.RequestEvent) error {
	userID, err := authenticateHermesRequest(app, e, hermesTransactionsWriteScope)
	if err != nil {
		return hermesAuthError(e, err)
	}
	body, err := decodeStrictJSON[transactionWriteRequest](e.Request, requestLocale(e.Request))
	if err != nil || !body.hasChanges() || body.Source.Set {
		return e.BadRequestError("INVALID_TRANSACTION", err)
	}
	record, err := app.FindFirstRecordByFilter("transactions", "id = {:id} && user = {:user}", dbx.Params{"id": strings.TrimSpace(e.Request.PathValue("id")), "user": userID})
	if err != nil {
		return e.NotFoundError("TRANSACTION_NOT_FOUND", err)
	}
	if err := applyTransactionWrite(app, record, userID, body, false); err != nil {
		return e.BadRequestError("INVALID_TRANSACTION", err)
	}
	if err := app.Save(record); err != nil {
		return e.BadRequestError("TRANSACTION_UPDATE_FAILED", err)
	}
	setPublicAPIHeaders(e.Response.Header())
	return apiSuccessJSON(e, http.StatusOK, transactionResponse{Transaction: transactionAPIFromRecord(record)})
}

func handleHermesTransactionDelete(app core.App, e *core.RequestEvent) error {
	userID, err := authenticateHermesRequest(app, e, hermesTransactionsWriteScope)
	if err != nil {
		return hermesAuthError(e, err)
	}
	record, err := app.FindFirstRecordByFilter("transactions", "id = {:id} && user = {:user}", dbx.Params{"id": strings.TrimSpace(e.Request.PathValue("id")), "user": userID})
	if err != nil {
		return e.NotFoundError("TRANSACTION_NOT_FOUND", err)
	}
	if err := app.Delete(record); err != nil {
		return e.BadRequestError("TRANSACTION_DELETE_FAILED", err)
	}
	setPublicAPIHeaders(e.Response.Header())
	return apiEmptySuccessJSON(e, http.StatusOK)
}
