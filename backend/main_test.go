package main

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestOrderChecksStockAndPersists(t *testing.T) {
	dir := t.TempDir()
	s := &Store{
		dir: dir, sessions: map[string]int{"test-session": 1},
		users: []User{{ID: 1, Role: "user"}},
		events: []Event{{
			ID: 1, Name: "Demo", Date: "2099-09-25", Price: 100, Stock: 2, Active: true,
		}},
	}
	request := func(quantity int) *httptest.ResponseRecorder {
		body, _ := json.Marshal(map[string]any{"event_id": 1, "quantity": quantity})
		recorder := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/api/orders", bytes.NewReader(body))
		req.AddCookie(&http.Cookie{Name: "iboutix_session", Value: "test-session"})
		s.ordersAPI(recorder, req)
		return recorder
	}
	if got := request(3).Code; got != http.StatusConflict {
		t.Fatalf("oversell status = %d, want %d", got, http.StatusConflict)
	}
	if got := request(2).Code; got != http.StatusCreated {
		t.Fatalf("valid order status = %d, want %d", got, http.StatusCreated)
	}
	if s.events[0].Stock != 2 || len(s.orders) != 1 {
		t.Fatalf("total stock/orders after booking = %d/%d", s.events[0].Stock, len(s.orders))
	}
	if _, err := os.Stat(filepath.Join(dir, "transactions.json")); err != nil {
		t.Fatalf("transactions.json was not persisted: %v", err)
	}
	recorder := httptest.NewRecorder()
	s.eventsAPI(recorder, httptest.NewRequest(http.MethodGet, "/api/events/1", nil))
	var event Event
	if err := json.Unmarshal(recorder.Body.Bytes(), &event); err != nil || event.Stock != 0 {
		t.Fatalf("available stock after booking = %d, err %v", event.Stock, err)
	}
}

func TestPBKDF2KnownVector(t *testing.T) {
	got := hex.EncodeToString(pbkdf2([]byte("password"), []byte("salt"), 1))
	const want = "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"
	if got != want {
		t.Fatalf("PBKDF2 vector = %s, want %s", got, want)
	}
}

func TestAdminRouteRejectsUser(t *testing.T) {
	s := &Store{sessions: map[string]int{"session": 1}, users: []User{{ID: 1, Role: "user"}}}
	req := httptest.NewRequest(http.MethodGet, "/api/admin/dashboard", nil)
	req.AddCookie(&http.Cookie{Name: "iboutix_session", Value: "session"})
	recorder := httptest.NewRecorder()
	s.adminDashboard(recorder, req)
	if recorder.Code != http.StatusForbidden {
		t.Fatalf("admin route status = %d, want %d", recorder.Code, http.StatusForbidden)
	}
}

func TestUsersOnlySeeTheirOwnOrders(t *testing.T) {
	s := &Store{
		sessions: map[string]int{"session-u1": 1},
		users:    []User{{ID: 1, Role: "user"}},
		orders: []Order{
			{ID: "owned", UserID: 1},
			{ID: "private", UserID: 2},
		},
	}
	req := httptest.NewRequest(http.MethodGet, "/api/orders", nil)
	req.AddCookie(&http.Cookie{Name: "iboutix_session", Value: "session-u1"})
	recorder := httptest.NewRecorder()
	s.ordersAPI(recorder, req)
	var orders []Order
	if err := json.Unmarshal(recorder.Body.Bytes(), &orders); err != nil {
		t.Fatal(err)
	}
	if recorder.Code != http.StatusOK || len(orders) != 1 || orders[0].ID != "owned" {
		t.Fatalf("user received orders: %#v, status %d", orders, recorder.Code)
	}
}

func TestPasswordHash(t *testing.T) {
	hash, err := hashPassword("password-aman")
	if err != nil || !verifyPassword("password-aman", hash) || verifyPassword("salah", hash) {
		t.Fatal("password hashing or verification failed")
	}
}

func TestRegisterCreatesUserRoleAndSession(t *testing.T) {
	s := &Store{dir: t.TempDir(), sessions: map[string]int{}}
	body := `{"name":"Demo User","email":"demo@example.test","password":"password-aman","confirm_password":"password-aman"}`
	recorder := httptest.NewRecorder()
	s.register(recorder, httptest.NewRequest(http.MethodPost, "/api/auth/register", bytes.NewBufferString(body)))
	if recorder.Code != http.StatusOK || len(recorder.Result().Cookies()) == 0 {
		t.Fatalf("register status/cookie = %d/%d", recorder.Code, len(recorder.Result().Cookies()))
	}
	if len(s.users) != 1 || s.users[0].Role != "user" || s.users[0].PasswordHash == "password-aman" {
		t.Fatal("registration did not create a hashed user role")
	}
	var public map[string]any
	if err := json.Unmarshal(recorder.Body.Bytes(), &public); err != nil {
		t.Fatal(err)
	}
	if _, exists := public["password_hash"]; exists {
		t.Fatal("auth response exposed password hash")
	}
	if _, ok := public["id"].(float64); !ok {
		t.Fatalf("user id is not numeric: %#v", public["id"])
	}
}

func TestMigrateUserIDsUpdatesOrderReferences(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "users.json"), []byte(`[{"id":"admin-demo"},{"id":"user-old"}]`), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "transactions.json"), []byte(`[{"id":"order-1","user_id":"user-old"}]`), 0600); err != nil {
		t.Fatal(err)
	}
	if err := migrateUserIDs(dir); err != nil {
		t.Fatal(err)
	}
	var users []User
	if err := readJSON(filepath.Join(dir, "users.json"), &users); err != nil || users[0].ID != 1 || users[1].ID != 2 {
		t.Fatalf("migrated users = %#v, err %v", users, err)
	}
	var orders []Order
	if err := readJSON(filepath.Join(dir, "transactions.json"), &orders); err != nil || orders[0].UserID != 2 {
		t.Fatalf("migrated orders = %#v, err %v", orders, err)
	}
}

func TestMigrateEventIDsUpdatesReferences(t *testing.T) {
	dir := t.TempDir()
	files := map[string]string{
		"events.json":        `[{"id":"event-old","name":"Concert"}]`,
		"transactions.json":  `[{"id":"order-1","event_id":"event-old"}]`,
		"home_sections.json": `[{"id":"featured","event_ids":["event-old"]}]`,
	}
	for name, content := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := migrateEventIDs(dir); err != nil {
		t.Fatal(err)
	}
	var events []Event
	var orders []Order
	var sections []HomeSection
	if err := readJSON(filepath.Join(dir, "events.json"), &events); err != nil {
		t.Fatal(err)
	}
	if err := readJSON(filepath.Join(dir, "transactions.json"), &orders); err != nil {
		t.Fatal(err)
	}
	if err := readJSON(filepath.Join(dir, "home_sections.json"), &sections); err != nil {
		t.Fatal(err)
	}
	if events[0].ID != 1 || orders[0].EventID != events[0].ID || sections[0].EventIDs[0] != events[0].ID {
		t.Fatalf("event references not migrated: events=%#v orders=%#v sections=%#v", events, orders, sections)
	}
}

func TestAdminCancellationRestoresAvailableStockOnce(t *testing.T) {
	s := &Store{
		dir: t.TempDir(), sessions: map[string]int{"admin-session": 1},
		users:  []User{{ID: 1, Role: "admin"}},
		events: []Event{{ID: 1, Name: "Demo", Stock: 10}},
		orders: []Order{{ID: "order-1", EventID: 1, Quantity: 3, Status: "confirmed"}},
	}
	cancel := func() *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/api/admin/transactions/order-1/cancel", nil)
		req.AddCookie(&http.Cookie{Name: "iboutix_session", Value: "admin-session"})
		recorder := httptest.NewRecorder()
		s.adminTransaction(recorder, req)
		return recorder
	}
	if got := cancel().Code; got != http.StatusOK {
		t.Fatalf("cancel status = %d", got)
	}
	if got := cancel().Code; got != http.StatusOK {
		t.Fatalf("repeat cancel status = %d", got)
	}
	if got := s.events[0].Stock - s.soldTickets(1); got != 10 {
		t.Fatalf("available after repeat cancel = %d, want 10", got)
	}
}

func TestAdminCannotSetStockBelowSoldTickets(t *testing.T) {
	s := &Store{
		dir: t.TempDir(), sessions: map[string]int{"admin-session": 1},
		users:  []User{{ID: 1, Role: "admin"}},
		events: []Event{{ID: 1, Name: "Demo", Artist: "Band", Date: "2099-09-25", Venue: "Hall", Stock: 5, Active: true}},
		orders: []Order{{ID: "order-1", EventID: 1, Quantity: 5, Status: "confirmed"}},
	}
	body := `{"name":"Demo","artist":"Band","category":"Konser","date":"2099-09-25","time":"19:00","venue":"Hall","description":"","price":100,"stock":4,"artwork":"night"}`
	req := httptest.NewRequest(http.MethodPut, "/api/admin/events/1", bytes.NewBufferString(body))
	req.AddCookie(&http.Cookie{Name: "iboutix_session", Value: "admin-session"})
	recorder := httptest.NewRecorder()
	s.adminEvent(recorder, req)
	if recorder.Code != http.StatusConflict {
		t.Fatalf("stock update status = %d, want %d", recorder.Code, http.StatusConflict)
	}
	if s.events[0].Stock != 5 {
		t.Fatalf("stock changed after rejected update: %d", s.events[0].Stock)
	}
}

func TestAdminHomeSectionsPersistAndRejectEmptyNames(t *testing.T) {
	s := &Store{
		dir: t.TempDir(), sessions: map[string]int{"admin-session": 1},
		users:    []User{{ID: 1, Role: "admin"}},
		events:   []Event{{ID: 1, Active: true}, {ID: 2, Active: false}},
		sections: []HomeSection{{ID: "upcoming", Name: "Event mendatang", EventIDs: []int{1}}},
	}
	send := func(body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPut, "/api/home-sections", bytes.NewBufferString(body))
		req.AddCookie(&http.Cookie{Name: "iboutix_session", Value: "admin-session"})
		recorder := httptest.NewRecorder()
		s.homeSections(recorder, req)
		return recorder
	}
	if got := send(`[{"id":"music","name":"Konser pilihan","event_ids":[1,2]}]`).Code; got != http.StatusOK {
		t.Fatalf("save section status = %d", got)
	}
	if len(s.sections) != 1 || s.sections[0].Name != "Konser pilihan" || len(s.sections[0].EventIDs) != 1 || s.sections[0].EventIDs[0] != 1 {
		t.Fatalf("saved sections = %#v", s.sections)
	}
	if _, err := os.Stat(filepath.Join(s.dir, "home_sections.json")); err != nil {
		t.Fatalf("home_sections.json was not persisted: %v", err)
	}
	if got := send(`[{"id":"music","name":" ","event_ids":[]}]`).Code; got != http.StatusBadRequest {
		t.Fatalf("empty section name status = %d, want %d", got, http.StatusBadRequest)
	}
}

func TestEventImageValidation(t *testing.T) {
	event := Event{Name: "Demo", Artist: "Band", Date: "2099-09-25", Venue: "Hall", BannerImage: "data:image/png;base64,iVBORw0KGgo=", DetailImage: "data:image/png;base64,iVBORw0KGgo="}
	if !validEvent(event) {
		t.Fatal("valid PNG event images rejected")
	}
	event.DetailImage = "data:image/svg+xml;base64,PHN2Zz4="
	if validEvent(event) {
		t.Fatal("SVG data URL accepted")
	}
	event.DetailImage = ""
	event.CardImage = "data:image/png;base64,%%%"
	if validEvent(event) {
		t.Fatal("malformed image data accepted")
	}
	event.CardImage = ""
	event.Featured = true
	if validEvent(event) {
		t.Fatal("featured event without a positive order accepted")
	}
	event.FeaturedOrder = 2
	if !validEvent(event) {
		t.Fatal("featured event with a positive order rejected")
	}
}

func TestProfileAvatarValidationAndUpdate(t *testing.T) {
	s := &Store{
		dir:      t.TempDir(),
		sessions: map[string]int{"s1": 1},
		users:    []User{{ID: 1, Name: "Lina", Email: "lina@example.test", Role: "user"}},
	}
	send := func(body string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPut, "/api/profile", bytes.NewBufferString(body))
		req.AddCookie(&http.Cookie{Name: "iboutix_session", Value: "s1"})
		rec := httptest.NewRecorder()
		s.profile(rec, req)
		return rec
	}

	if got := send(`{"name":"Lina","email":"lina@example.test","avatar":"data:image/svg+xml;base64,PHN2Zz4="}`).Code; got != http.StatusBadRequest {
		t.Fatalf("svg avatar status = %d, want %d", got, http.StatusBadRequest)
	}

	valid := `{"name":"Lina Baru","email":"lina@example.test","avatar":"data:image/png;base64,iVBORw0KGgo="}`
	rec := send(valid)
	if rec.Code != http.StatusOK {
		t.Fatalf("valid avatar status = %d", rec.Code)
	}
	if s.users[0].Avatar != "data:image/png;base64,iVBORw0KGgo=" {
		t.Fatalf("avatar not persisted: %q", s.users[0].Avatar)
	}

	if got := send(`{"name":"Lina Baru","email":"lina@example.test","avatar":""}`).Code; got != http.StatusOK || s.users[0].Avatar != "" {
		t.Fatalf("avatar clear failed: status %d avatar %q", got, s.users[0].Avatar)
	}

	if got := send(`{"name":"Lina Baru","email":"lina@example.test","gender":"Salah"}`).Code; got != http.StatusBadRequest {
		t.Fatalf("invalid gender status = %d, want %d", got, http.StatusBadRequest)
	}

	extra := `{"name":"Lina Baru","email":"lina@example.test","phone":"08123456789","birth_date":"2001-05-14","gender":"Perempuan","identity_no":"3174011405010001"}`
	if got := send(extra).Code; got != http.StatusOK {
		t.Fatalf("extended profile status = %d", got)
	}
	if s.users[0].Phone != "08123456789" || s.users[0].BirthDate != "2001-05-14" || s.users[0].Gender != "Perempuan" || s.users[0].IdentityNo != "3174011405010001" {
		t.Fatalf("extended fields not persisted: %#v", s.users[0])
	}
}
