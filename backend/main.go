package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

type Event struct {
	ID            int    `json:"id"`
	Name          string `json:"name"`
	Artist        string `json:"artist"`
	EventType     string `json:"event_type"`
	Location      string `json:"location"`
	EventDate     string `json:"event_date"`
	Category      string `json:"category"`
	Date          string `json:"date"`
	Time          string `json:"time"`
	Venue         string `json:"venue"`
	Description   string `json:"description"`
	Price         int    `json:"price"`
	Stock         int    `json:"stock"`
	Active        bool   `json:"active"`
	Artwork       string `json:"artwork"`
	Image         string `json:"image,omitempty"`
	BannerImage   string `json:"banner_image,omitempty"`
	CardImage     string `json:"card_image,omitempty"`
	DetailImage   string `json:"detail_image,omitempty"`
	Featured      bool   `json:"featured"`
	FeaturedOrder int    `json:"featured_order"`
}

type HomeSection struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	EventIDs []int  `json:"event_ids"`
}

type User struct {
	ID           int    `json:"id"`
	Name         string `json:"name"`
	Email        string `json:"email"`
	PasswordHash string `json:"password_hash"`
	Role         string `json:"role"`
	CreatedAt    string `json:"created_at"`
	Avatar       string `json:"avatar,omitempty"`
	Phone        string `json:"phone,omitempty"`
	BirthDate    string `json:"birth_date,omitempty"`
	Gender       string `json:"gender,omitempty"`
	IdentityNo   string `json:"identity_no,omitempty"`
}

type Order struct {
	ID        string    `json:"id"`
	UserID    int       `json:"user_id"`
	EventID   int       `json:"event_id"`
	EventName string    `json:"event_name"`
	Quantity  int       `json:"quantity"`
	Total     int       `json:"total"`
	Status    string    `json:"status"`
	CreatedAt time.Time `json:"created_at"`
}

type Store struct {
	mu       sync.Mutex
	events   []Event
	sections []HomeSection
	orders   []Order
	users    []User
	sessions map[string]int
	dir      string
}

func readJSON(path string, out any) error {
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}

func (s *Store) save(name string, value any) error {
	b, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return err
	}
	tmp := filepath.Join(s.dir, name+".tmp")
	if err = os.WriteFile(tmp, b, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, filepath.Join(s.dir, name))
}

func migrateUserIDs(dir string) error {
	usersPath := filepath.Join(dir, "users.json")
	usersData, err := os.ReadFile(usersPath)
	if err != nil {
		return err
	}
	var users []map[string]json.RawMessage
	if err := json.Unmarshal(usersData, &users); err != nil {
		return err
	}
	ids := make(map[string]int, len(users))
	for i, user := range users {
		var oldID any
		if err := json.Unmarshal(user["id"], &oldID); err != nil {
			return err
		}
		ids[fmt.Sprint(oldID)] = i + 1
		user["id"], _ = json.Marshal(i + 1)
	}
	migratedUsers, err := json.MarshalIndent(users, "", "  ")
	if err != nil {
		return err
	}

	ordersPath := filepath.Join(dir, "transactions.json")
	ordersData, err := os.ReadFile(ordersPath)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	if err == nil {
		var orders []map[string]json.RawMessage
		if err := json.Unmarshal(ordersData, &orders); err != nil {
			return err
		}
		for _, order := range orders {
			var oldID any
			if err := json.Unmarshal(order["user_id"], &oldID); err != nil {
				return err
			}
			id, ok := ids[fmt.Sprint(oldID)]
			if !ok {
				return fmt.Errorf("transaksi mengacu ke user yang tidak ditemukan: %v", oldID)
			}
			order["user_id"], _ = json.Marshal(id)
		}
		migratedOrders, err := json.MarshalIndent(orders, "", "  ")
		if err != nil {
			return err
		}
		tmp := ordersPath + ".tmp"
		if err := os.WriteFile(tmp, migratedOrders, 0600); err != nil {
			return err
		}
		if err := os.Rename(tmp, ordersPath); err != nil {
			return err
		}
	}
	tmp := usersPath + ".tmp"
	if err := os.WriteFile(tmp, migratedUsers, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, usersPath)
}

func migrateEventIDs(dir string) error {
	path := filepath.Join(dir, "events.json")
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var events []map[string]json.RawMessage
	if err := json.Unmarshal(data, &events); err != nil {
		return err
	}
	ids := make(map[string]int, len(events))
	nextID := len(events) + 1
	for i, event := range events {
		var oldID any
		if err := json.Unmarshal(event["id"], &oldID); err != nil {
			return err
		}
		ids[fmt.Sprint(oldID)] = i + 1
		event["id"], _ = json.Marshal(i + 1)
	}
	eventsData, err := json.MarshalIndent(events, "", "  ")
	if err != nil {
		return err
	}
	for _, file := range []string{"transactions.json", "home_sections.json"} {
		filePath := filepath.Join(dir, file)
		data, err := os.ReadFile(filePath)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return err
		}
		if file == "transactions.json" {
			var orders []map[string]json.RawMessage
			if err := json.Unmarshal(data, &orders); err != nil {
				return err
			}
			for _, order := range orders {
				if len(order["event_id"]) == 0 {
					continue
				}
				var oldID any
				if err := json.Unmarshal(order["event_id"], &oldID); err != nil {
					return err
				}
				id, ok := ids[fmt.Sprint(oldID)]
				if !ok {
					if numericID, numeric := oldID.(float64); numeric {
						id = int(numericID)
					} else {
						id = nextID
						nextID++
					}
					ids[fmt.Sprint(oldID)] = id
				}
				order["event_id"], _ = json.Marshal(id)
			}
			data, err = json.MarshalIndent(orders, "", "  ")
		} else {
			var sections []map[string]json.RawMessage
			if err := json.Unmarshal(data, &sections); err != nil {
				return err
			}
			for _, section := range sections {
				var oldIDs []any
				if err := json.Unmarshal(section["event_ids"], &oldIDs); err != nil {
					return err
				}
				newIDs := make([]int, 0, len(oldIDs))
				for _, oldID := range oldIDs {
					id, ok := ids[fmt.Sprint(oldID)]
					if !ok {
						if numericID, numeric := oldID.(float64); numeric {
							id = int(numericID)
						} else {
							id = nextID
							nextID++
						}
						ids[fmt.Sprint(oldID)] = id
					}
					newIDs = append(newIDs, id)
				}
				section["event_ids"], _ = json.Marshal(newIDs)
			}
			data, err = json.MarshalIndent(sections, "", "  ")
		}
		if err != nil {
			return err
		}
		tmp := filePath + ".tmp"
		if err := os.WriteFile(tmp, data, 0600); err != nil {
			return err
		}
		if err := os.Rename(tmp, filePath); err != nil {
			return err
		}
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, eventsData, 0600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func decodeJSON(w http.ResponseWriter, r *http.Request, out any) bool {
	return decodeJSONLimit(w, r, out, 2<<20)
}

func decodeAdminEventJSON(w http.ResponseWriter, r *http.Request, out any) bool {
	return decodeJSONLimit(w, r, out, 42<<20)
}

func decodeJSONLimit(w http.ResponseWriter, r *http.Request, out any, limit int64) bool {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if decoder.Decode(out) != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Format data tidak valid"})
		return false
	}
	return true
}

func (s *Store) eventsAPI(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	idText := strings.Trim(strings.TrimPrefix(r.URL.Path, "/api/events"), "/")
	id, err := strconv.Atoi(idText)
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	if idText != "" && err != nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "Event tidak ditemukan"})
		return
	}
	if id != 0 {
		for _, event := range s.events {
			if event.ID == id && event.Active {
				event.Stock -= s.soldTickets(event.ID)
				writeJSON(w, http.StatusOK, event)
				return
			}
		}
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "Event tidak ditemukan"})
		return
	}
	public := make([]Event, 0, len(s.events))
	for _, event := range s.events {
		if event.Active {
			event.Stock -= s.soldTickets(event.ID)
			public = append(public, event)
		}
	}
	writeJSON(w, http.StatusOK, public)
}

func (s *Store) ordersAPI(w http.ResponseWriter, r *http.Request) {
	user, ok := s.currentUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "Silakan login untuk melihat atau memesan tiket"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if r.Method == http.MethodGet {
		orders := make([]Order, 0)
		for _, order := range s.orders {
			if user.Role == "admin" || order.UserID == user.ID {
				orders = append(orders, order)
			}
		}
		writeJSON(w, http.StatusOK, orders)
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	var input struct {
		EventID  int `json:"event_id"`
		Quantity int `json:"quantity"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	if input.Quantity < 1 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Jumlah tiket minimal satu"})
		return
	}
	for i := range s.events {
		event := &s.events[i]
		if event.ID != input.EventID || !event.Active {
			continue
		}
		date, err := time.Parse("2006-01-02", event.Date)
		if err != nil || date.Before(time.Now().Truncate(24*time.Hour)) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Event sudah selesai atau tanggalnya tidak valid"})
			return
		}
		if input.Quantity > event.Stock-s.soldTickets(event.ID) {
			writeJSON(w, http.StatusConflict, map[string]string{"error": "Stok tiket tidak mencukupi"})
			return
		}
		order := Order{ID: fmt.Sprintf("IB-%d", time.Now().UnixNano()), UserID: user.ID, EventID: event.ID, EventName: event.Name, Quantity: input.Quantity, Total: event.Price * input.Quantity, Status: "confirmed", CreatedAt: time.Now()}
		s.orders = append(s.orders, order)
		if err := s.save("transactions.json", s.orders); err != nil {
			s.orders = s.orders[:len(s.orders)-1]
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Pesanan gagal disimpan"})
			return
		}
		writeJSON(w, http.StatusCreated, order)
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "Event tidak ditemukan"})
}

func (s *Store) soldTickets(eventID int) int {
	sold := 0
	for _, order := range s.orders {
		if order.EventID == eventID && order.Status == "confirmed" {
			sold += order.Quantity
		}
	}
	return sold
}

func main() {
	dataDir := os.Getenv("IBOUTIX_DATA")
	if dataDir == "" {
		dataDir = "data"
	}
	if err := os.MkdirAll(dataDir, 0755); err != nil {
		log.Fatal(err)
	}
	if err := migrateUserIDs(dataDir); err != nil && !os.IsNotExist(err) {
		log.Fatalf("Migrasi ID users: %v", err)
	}
	if err := migrateEventIDs(dataDir); err != nil && !os.IsNotExist(err) {
		log.Fatalf("Migrasi ID events: %v", err)
	}
	s := &Store{dir: dataDir, sessions: make(map[string]int)}
	for file, target := range map[string]any{"events.json": &s.events, "transactions.json": &s.orders, "users.json": &s.users, "home_sections.json": &s.sections} {
		err := readJSON(filepath.Join(dataDir, file), target)
		if err != nil && !os.IsNotExist(err) {
			log.Fatalf("Baca %s: %v", file, err)
		}
	}
	if s.sections == nil {
		ids := make([]int, 0, len(s.events))
		for _, event := range s.events {
			if event.Active {
				ids = append(ids, event.ID)
			}
		}
		s.sections = []HomeSection{{ID: "upcoming", Name: "Event mendatang", EventIDs: ids}}
		if err := s.save("home_sections.json", s.sections); err != nil {
			log.Fatal(err)
		}
	}
	eventsChanged := false
	for i := range s.events {
		if s.events[i].EventType == "" {
			s.events[i].EventType = s.events[i].Category
			eventsChanged = true
		}
		if s.events[i].Location == "" {
			s.events[i].Location = s.events[i].Venue
			eventsChanged = true
		}
		if s.events[i].EventDate == "" {
			s.events[i].EventDate = s.events[i].Date
			eventsChanged = true
		}
	}
	if eventsChanged {
		if err := s.save("events.json", s.events); err != nil {
			log.Fatalf("Migrasi events.json: %v", err)
		}
	}
	usersChanged := false
	for i := range s.users {
		if s.users[i].CreatedAt == "" {
			usersChanged = true
		}
	}
	if usersChanged {
		if err := s.save("users.json", s.users); err != nil {
			log.Fatalf("Migrasi users.json: %v", err)
		}
	}
	if len(s.users) == 0 {
		hash, err := hashPassword("Admin123!")
		if err != nil {
			log.Fatal(err)
		}
		s.users = []User{{ID: 1, Name: "Admin iBouTix", Email: "admin@iboutix.local", PasswordHash: hash, Role: "admin", CreatedAt: time.Now().Format(time.RFC3339)}}
		if err := s.save("users.json", s.users); err != nil {
			log.Fatal(err)
		}
		log.Println("Akun demo admin dibuat: admin@iboutix.local")
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/api/auth/register", s.register)
	mux.HandleFunc("/api/auth/login", s.login)
	mux.HandleFunc("/api/auth/logout", s.logout)
	mux.HandleFunc("/api/auth/me", s.me)
	mux.HandleFunc("/api/profile", s.profile)
	mux.HandleFunc("/api/profile/password", s.changePassword)
	mux.HandleFunc("/api/events", s.eventsAPI)
	mux.HandleFunc("/api/events/", s.eventsAPI)
	mux.HandleFunc("/api/home-sections", s.homeSections)
	mux.HandleFunc("/api/orders", s.ordersAPI)
	mux.HandleFunc("/api/admin/dashboard", s.adminDashboard)
	mux.HandleFunc("/api/admin/events", s.adminEvents)
	mux.HandleFunc("/api/admin/events/", s.adminEvent)
	mux.HandleFunc("/api/admin/transactions", s.adminTransactions)
	mux.HandleFunc("/api/admin/transactions/", s.adminTransaction)
	mux.HandleFunc("/api/admin/users", s.adminUsers)
	mux.HandleFunc("/api/admin/reports/sales.csv", s.adminSalesCSV)
	files := http.FileServer(http.Dir("frontend"))
	mux.Handle("/", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		files.ServeHTTP(w, r)
	}))
	addr := "127.0.0.1:" + strconv.Itoa(8080)
	log.Printf("iBouTix berjalan di http://%s", addr)
	log.Fatal(http.ListenAndServe(addr, mux))
}
