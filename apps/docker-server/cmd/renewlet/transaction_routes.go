package main

// transaction_routes.go 提供与 Cloudflare Worker 同形的实际流水 CRUD。
// subscription 只是可选 owner-safe 关联；本文件不会被订阅续费流程调用。
import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/core"
)

type transactionCursorPayload struct {
	OccurredAt string `json:"occurredAt"`
	ID         string `json:"id"`
}

type transactionWriteRequest struct {
	Type           optionalJSONField[string]   `json:"type"`
	Amount         optionalJSONField[string]   `json:"amount"`
	Currency       optionalJSONField[string]   `json:"currency"`
	OccurredAt     optionalJSONField[string]   `json:"occurredAt"`
	Category       optionalJSONField[string]   `json:"category"`
	Merchant       optionalJSONField[string]   `json:"merchant"`
	PaymentMethod  optionalJSONField[string]   `json:"paymentMethod"`
	SubscriptionID optionalJSONField[string]   `json:"subscriptionId"`
	Note           optionalJSONField[string]   `json:"note"`
	Tags           optionalJSONField[[]string] `json:"tags"`
	Source         optionalJSONField[string]   `json:"source"`
	SourceRef      optionalJSONField[string]   `json:"sourceRef"`
	IdempotencyKey optionalJSONField[string]   `json:"idempotencyKey"`
}

func (r transactionWriteRequest) hasChanges() bool {
	return r.Type.Set || r.Amount.Set || r.Currency.Set || r.OccurredAt.Set || r.Category.Set || r.Merchant.Set ||
		r.PaymentMethod.Set || r.SubscriptionID.Set || r.Note.Set || r.Tags.Set || r.Source.Set || r.SourceRef.Set || r.IdempotencyKey.Set
}

type transactionsListResponse struct {
	Transactions []map[string]interface{} `json:"transactions"`
	NextCursor   *string                  `json:"nextCursor"`
	Total        int64                    `json:"total"`
}

type transactionResponse struct {
	Transaction map[string]interface{} `json:"transaction"`
}

func transactionAPIFromRecord(record *core.Record) map[string]interface{} {
	created, updated := "", ""
	if !record.GetDateTime("created").IsZero() {
		created = record.GetDateTime("created").Time().UTC().Format(time.RFC3339Nano)
	}
	if !record.GetDateTime("updated").IsZero() {
		updated = record.GetDateTime("updated").Time().UTC().Format(time.RFC3339Nano)
	}
	return map[string]interface{}{
		"id": record.Id, "type": record.GetString("type"), "amount": record.GetString("amount"),
		"currency": record.GetString("currency"), "occurredAt": record.GetString("occurredAt"), "category": record.GetString("category"),
		"merchant": nullableStringForResponse(record.GetString("merchant")), "paymentMethod": nullableStringForResponse(record.GetString("paymentMethod")),
		"subscriptionId": nullableStringForResponse(record.GetString("subscription")), "note": nullableStringForResponse(record.GetString("note")),
		"tags": jsonValueForResponse(record.Get("tags"), []string{}), "source": record.GetString("source"),
		"sourceRef": nullableStringForResponse(record.GetString("sourceRef")), "idempotencyKey": nullableStringForResponse(record.GetString("idempotencyKey")),
		"createdAt": created, "updatedAt": updated,
	}
}

func handleTransactionsList(app core.App, e *core.RequestEvent) error {
	limit := 50
	if value := e.Request.URL.Query().Get("limit"); value != "" {
		parsed, err := strconv.Atoi(value)
		if err != nil || parsed < 1 || parsed > 100 {
			return e.BadRequestError("INVALID_LIMIT", err)
		}
		limit = parsed
	}
	filterParts := []string{"user = {:user}"}
	countParts := []string{"[[user]] = {:user}"}
	params := dbx.Params{"user": e.Auth.Id}
	for _, item := range []struct {
		query string
		field string
	}{
		{query: "type", field: "type"},
		{query: "category", field: "category"},
		{query: "currency", field: "currency"},
		{query: "subscriptionId", field: "subscription"},
	} {
		if value := strings.TrimSpace(e.Request.URL.Query().Get(item.query)); value != "" {
			params[item.query] = value
			filterParts = append(filterParts, item.field+" = {:"+item.query+"}")
			countParts = append(countParts, "[["+item.field+"]] = {:"+item.query+"}")
		}
	}
	for _, item := range []struct {
		query    string
		operator string
	}{
		{query: "from", operator: ">="},
		{query: "to", operator: "<="},
	} {
		if value := strings.TrimSpace(e.Request.URL.Query().Get(item.query)); value != "" {
			if _, err := time.Parse(time.RFC3339, value); err != nil {
				return e.BadRequestError("INVALID_TRANSACTION_RANGE", err)
			}
			params[item.query] = value
			filterParts = append(filterParts, "occurredAt "+item.operator+" {:"+item.query+"}")
			countParts = append(countParts, "[[occurredAt]] "+item.operator+" {:"+item.query+"}")
		}
	}
	countParams := dbx.Params{}
	for key, value := range params {
		countParams[key] = value
	}
	if value := strings.TrimSpace(e.Request.URL.Query().Get("cursor")); value != "" {
		cursor, err := parseTransactionCursor(value)
		if err != nil {
			return e.BadRequestError("INVALID_CURSOR", err)
		}
		params["cursorOccurredAt"] = cursor.OccurredAt
		params["cursorId"] = cursor.ID
		filterParts = append(filterParts, "(occurredAt < {:cursorOccurredAt} || (occurredAt = {:cursorOccurredAt} && id < {:cursorId}))")
	}
	rows, err := app.FindRecordsByFilter("transactions", strings.Join(filterParts, " && "), "-occurredAt,-id", limit+1, 0, params)
	if err != nil {
		return e.InternalServerError("TRANSACTIONS_LIST_FAILED", err)
	}
	pageRows := rows
	var nextCursor *string
	if len(rows) > limit {
		pageRows = rows[:limit]
		value := encodeTransactionCursor(pageRows[len(pageRows)-1])
		nextCursor = &value
	}
	items := make([]map[string]interface{}, 0, len(pageRows))
	for _, row := range pageRows {
		items = append(items, transactionAPIFromRecord(row))
	}
	total, err := app.CountRecords("transactions", dbx.NewExp(strings.Join(countParts, " AND "), countParams))
	if err != nil {
		return e.InternalServerError("TRANSACTIONS_COUNT_FAILED", err)
	}
	return apiSuccessJSON(e, http.StatusOK, transactionsListResponse{Transactions: items, NextCursor: nextCursor, Total: total})
}

func parseTransactionCursor(value string) (transactionCursorPayload, error) {
	var cursor transactionCursorPayload
	data, err := base64.StdEncoding.DecodeString(value)
	if err != nil {
		return cursor, err
	}
	if err := json.Unmarshal(data, &cursor); err != nil {
		return cursor, err
	}
	if strings.TrimSpace(cursor.ID) == "" {
		return cursor, errors.New("invalid cursor")
	}
	if _, err := time.Parse(time.RFC3339, cursor.OccurredAt); err != nil {
		return cursor, errors.New("invalid cursor")
	}
	return cursor, nil
}

func encodeTransactionCursor(record *core.Record) string {
	data, _ := json.Marshal(transactionCursorPayload{OccurredAt: record.GetString("occurredAt"), ID: record.Id})
	return base64.StdEncoding.EncodeToString(data)
}

func findOwnedTransaction(app core.App, e *core.RequestEvent) (*core.Record, error) {
	return app.FindFirstRecordByFilter("transactions", "id = {:id} && user = {:user}", dbx.Params{"id": strings.TrimSpace(e.Request.PathValue("id")), "user": e.Auth.Id})
}

func applyTransactionWrite(app core.App, record *core.Record, userID string, body transactionWriteRequest, create bool) error {
	if create && (!body.Type.Set || !body.Amount.Set || !body.Currency.Set || !body.OccurredAt.Set || !body.Category.Set) {
		return errors.New("missing required transaction fields")
	}
	setString := func(field string, value optionalJSONField[string]) {
		if value.Set {
			if value.Null {
				record.Set(field, "")
			} else {
				record.Set(field, strings.TrimSpace(value.Value))
			}
		}
	}
	setString("type", body.Type)
	setString("amount", body.Amount)
	setString("currency", body.Currency)
	setString("occurredAt", body.OccurredAt)
	setString("category", body.Category)
	setString("merchant", body.Merchant)
	setString("paymentMethod", body.PaymentMethod)
	setString("note", body.Note)
	setString("source", body.Source)
	setString("sourceRef", body.SourceRef)
	setString("idempotencyKey", body.IdempotencyKey)
	if create && !body.Source.Set {
		record.Set("source", "web")
	}
	if create && !body.Tags.Set {
		record.Set("tags", []string{})
	} else if body.Tags.Set {
		if body.Tags.Null {
			record.Set("tags", []string{})
		} else {
			record.Set("tags", body.Tags.Value)
		}
	}
	if body.SubscriptionID.Set {
		if body.SubscriptionID.Null || strings.TrimSpace(body.SubscriptionID.Value) == "" {
			record.Set("subscription", "")
		} else {
			id := strings.TrimSpace(body.SubscriptionID.Value)
			if _, err := app.FindFirstRecordByFilter("subscriptions", "id = {:id} && user = {:user}", dbx.Params{"id": id, "user": userID}); err != nil {
				return fmt.Errorf("invalid subscription: %w", err)
			}
			record.Set("subscription", id)
		}
	}
	if _, err := time.Parse(time.RFC3339, record.GetString("occurredAt")); err != nil {
		return fmt.Errorf("invalid occurredAt: %w", err)
	}
	return nil
}

func handleTransactionCreate(app core.App, e *core.RequestEvent) error {
	body, err := decodeStrictJSON[transactionWriteRequest](e.Request, requestLocale(e.Request))
	if err != nil {
		return e.BadRequestError("INVALID_TRANSACTION", err)
	}
	collection, err := app.FindCollectionByNameOrId("transactions")
	if err != nil {
		return e.InternalServerError("TRANSACTIONS_SCHEMA_MISSING", err)
	}
	record := core.NewRecord(collection)
	record.Set("user", e.Auth.Id)
	if err := applyTransactionWrite(app, record, e.Auth.Id, body, true); err != nil {
		return e.BadRequestError("INVALID_TRANSACTION", err)
	}
	if err := app.Save(record); err != nil {
		return e.BadRequestError("TRANSACTION_CREATE_FAILED", err)
	}
	return apiSuccessJSON(e, http.StatusCreated, transactionResponse{Transaction: transactionAPIFromRecord(record)})
}

func handleTransactionUpdate(app core.App, e *core.RequestEvent) error {
	body, err := decodeStrictJSON[transactionWriteRequest](e.Request, requestLocale(e.Request))
	if err != nil || !body.hasChanges() {
		return e.BadRequestError("INVALID_TRANSACTION", err)
	}
	record, err := findOwnedTransaction(app, e)
	if err != nil {
		return e.NotFoundError("TRANSACTION_NOT_FOUND", err)
	}
	if err := applyTransactionWrite(app, record, e.Auth.Id, body, false); err != nil {
		return e.BadRequestError("INVALID_TRANSACTION", err)
	}
	if err := app.Save(record); err != nil {
		return e.BadRequestError("TRANSACTION_UPDATE_FAILED", err)
	}
	return apiSuccessJSON(e, http.StatusOK, transactionResponse{Transaction: transactionAPIFromRecord(record)})
}

func handleTransactionDelete(app core.App, e *core.RequestEvent) error {
	record, err := findOwnedTransaction(app, e)
	if err != nil {
		return e.NotFoundError("TRANSACTION_NOT_FOUND", err)
	}
	if err := app.Delete(record); err != nil {
		return e.BadRequestError("TRANSACTION_DELETE_FAILED", err)
	}
	return apiEmptySuccessJSON(e, http.StatusOK)
}
