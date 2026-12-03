package main

import (
	"bytes"
	"encoding/base64"
	"encoding/csv"
	"net/http"
	"strconv"
	"strings"
	"time"
)

func (s *Store) requireAdmin(w http.ResponseWriter, r *http.Request) bool {
	user, ok := s.currentUser(r)
	if !ok || user.Role != "admin" {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "Akses khusus admin"})
		return false
	}
	return true
}

func (s *Store) homeSections(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		s.mu.Lock()
		defer s.mu.Unlock()
		writeJSON(w, http.StatusOK, append([]HomeSection{}, s.sections...))
		return
	}
	if r.Method != http.MethodPut || !s.requireAdmin(w, r) {
		if r.Method != http.MethodPut {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		}
		return
	}
	var sections []HomeSection
	if !decodeJSON(w, r, &sections) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	ids := make(map[string]bool)
	eventIDs := make(map[int]bool)
	for _, event := range s.events {
		if event.Active {
			eventIDs[event.ID] = true
		}
	}
	for i := range sections {
		sections[i].ID = strings.TrimSpace(sections[i].ID)
		sections[i].Name = strings.TrimSpace(sections[i].Name)
		if sections[i].ID == "" || ids[sections[i].ID] || sections[i].Name == "" || len(sections[i].Name) > 80 {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Nama dan ID section harus diisi dan unik"})
			return
		}
		ids[sections[i].ID] = true
		uniqueEvents := make(map[int]bool)
		validEvents := make([]int, 0, len(sections[i].EventIDs))
		for _, id := range sections[i].EventIDs {
			if eventIDs[id] && !uniqueEvents[id] {
				uniqueEvents[id] = true
				validEvents = append(validEvents, id)
			}
		}
		sections[i].EventIDs = validEvents
	}
	old := s.sections
	s.sections = sections
	if err := s.save("home_sections.json", s.sections); err != nil {
		s.sections = old
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Section gagal disimpan"})
		return
	}
	writeJSON(w, http.StatusOK, s.sections)
}

func (s *Store) adminDashboard(w http.ResponseWriter, r *http.Request) {
	if !s.requireAdmin(w, r) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	active, tickets, revenue, confirmedTransactions := 0, 0, 0, 0
	for _, event := range s.events {
		if event.Active {
			active++
		}
	}
	for _, order := range s.orders {
		if order.Status == "confirmed" {
			tickets += order.Quantity
			revenue += order.Total
			confirmedTransactions++
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"total_events": len(s.events), "active_events": active,
		"total_transactions": len(s.orders), "confirmed_transactions": confirmedTransactions, "tickets_sold": tickets,
		"simulated_revenue": revenue, "recent_transactions": s.orders,
	})
}

func validEvent(event Event) bool {
	_, err := time.Parse("2006-01-02", event.Date)
	if event.Featured && event.FeaturedOrder < 1 {
		return false
	}
	if !validEventImage(event.Image) || !validEventImage(event.BannerImage) || !validEventImage(event.CardImage) || !validEventImage(event.DetailImage) {
		return false
	}
	return strings.TrimSpace(event.Name) != "" && strings.TrimSpace(event.Artist) != "" &&
		strings.TrimSpace(event.Venue) != "" &&
		event.Price >= 0 && event.Stock >= 0 && err == nil
}

func validEventImage(value string) bool {
	if value == "" {
		return true
	}
	parts := strings.SplitN(value, ",", 2)
	if len(parts) != 2 || (parts[0] != "data:image/jpeg;base64" && parts[0] != "data:image/png;base64" && parts[0] != "data:image/webp;base64") {
		return false
	}
	image, err := base64.StdEncoding.DecodeString(parts[1])
	if err != nil || len(image) == 0 || len(image) > 10*1024*1024 {
		return false
	}
	return parts[0] == "data:image/png;base64" && bytes.HasPrefix(image, []byte("\x89PNG\r\n\x1a\n")) ||
		parts[0] == "data:image/jpeg;base64" && bytes.HasPrefix(image, []byte{0xff, 0xd8, 0xff}) ||
		parts[0] == "data:image/webp;base64" && len(image) >= 12 && string(image[:4]) == "RIFF" && string(image[8:12]) == "WEBP"
}

func (s *Store) adminEvents(w http.ResponseWriter, r *http.Request) {
	if !s.requireAdmin(w, r) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if r.Method == http.MethodGet {
		writeJSON(w, http.StatusOK, s.events)
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	var event Event
	if !decodeAdminEventJSON(w, r, &event) {
		return
	}
	if event.Date == "" {
		event.Date = event.EventDate
	}
	if event.Venue == "" {
		event.Venue = event.Location
	}
	if event.Category == "" {
		event.Category = event.EventType
	}
	event.EventDate, event.Location, event.EventType = event.Date, event.Venue, event.Category
	if !validEvent(event) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Lengkapi data event, tanggal, harga, dan stok dengan benar"})
		return
	}
	event.ID = 1
	for _, existing := range s.events {
		if existing.ID >= event.ID {
			event.ID = existing.ID + 1
		}
	}
	for _, order := range s.orders {
		if order.EventID >= event.ID {
			event.ID = order.EventID + 1
		}
	}
	for _, section := range s.sections {
		for _, id := range section.EventIDs {
			if id >= event.ID {
				event.ID = id + 1
			}
		}
	}
	event.Active = true
	s.events = append(s.events, event)
	if err := s.save("events.json", s.events); err != nil {
		s.events = s.events[:len(s.events)-1]
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Event gagal disimpan"})
		return
	}
	writeJSON(w, http.StatusCreated, event)
}

func (s *Store) adminEvent(w http.ResponseWriter, r *http.Request) {
	if !s.requireAdmin(w, r) {
		return
	}
	id, err := strconv.Atoi(strings.TrimPrefix(r.URL.Path, "/api/admin/events/"))
	if err != nil || id < 1 {
		writeJSON(w, http.StatusNotFound, map[string]string{"error": "Event tidak ditemukan"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.events {
		if s.events[i].ID != id {
			continue
		}
		if r.Method == http.MethodDelete {
			s.events[i].Active = false
			if err := s.save("events.json", s.events); err != nil {
				s.events[i].Active = true
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Event gagal dinonaktifkan"})
				return
			}
			writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
			return
		}
		if r.Method != http.MethodPut {
			writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
			return
		}
		var updated Event
		if !decodeAdminEventJSON(w, r, &updated) {
			return
		}
		if updated.Date == "" {
			updated.Date = updated.EventDate
		}
		if updated.Venue == "" {
			updated.Venue = updated.Location
		}
		if updated.Category == "" {
			updated.Category = updated.EventType
		}
		updated.EventDate, updated.Location, updated.EventType = updated.Date, updated.Venue, updated.Category
		if !validEvent(updated) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Data event tidak valid"})
			return
		}
		sold := 0
		for _, order := range s.orders {
			if order.EventID == id && order.Status == "confirmed" {
				sold += order.Quantity
			}
		}
		if updated.Stock < sold {
			writeJSON(w, http.StatusConflict, map[string]string{"error": "Stok tidak boleh lebih kecil dari tiket terjual"})
			return
		}
		updated.ID, updated.Active = id, s.events[i].Active
		old := s.events[i]
		s.events[i] = updated
		if err := s.save("events.json", s.events); err != nil {
			s.events[i] = old
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Event gagal diperbarui"})
			return
		}
		writeJSON(w, http.StatusOK, updated)
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "Event tidak ditemukan"})
}

func (s *Store) adminTransactions(w http.ResponseWriter, r *http.Request) {
	if !s.requireAdmin(w, r) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	writeJSON(w, http.StatusOK, s.orders)
}

func (s *Store) adminTransaction(w http.ResponseWriter, r *http.Request) {
	if !s.requireAdmin(w, r) {
		return
	}
	if r.Method != http.MethodPost || !strings.HasSuffix(r.URL.Path, "/cancel") {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	id := strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/api/admin/transactions/"), "/cancel")
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.orders {
		if s.orders[i].ID != id {
			continue
		}
		if s.orders[i].Status == "cancelled" {
			writeJSON(w, http.StatusOK, s.orders[i])
			return
		}
		if s.orders[i].Status != "confirmed" {
			writeJSON(w, http.StatusConflict, map[string]string{"error": "Status transaksi tidak dapat dibatalkan"})
			return
		}
		order := s.orders[i]
		s.orders[i].Status = "cancelled"
		if err := s.save("transactions.json", s.orders); err != nil {
			s.orders[i] = order
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Pembatalan gagal disimpan"})
			return
		}
		writeJSON(w, http.StatusOK, s.orders[i])
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "Transaksi tidak ditemukan"})
}

func (s *Store) adminUsers(w http.ResponseWriter, r *http.Request) {
	if !s.requireAdmin(w, r) {
		return
	}
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	users := make([]map[string]any, 0, len(s.users))
	for _, user := range s.users {
		count := 0
		for _, order := range s.orders {
			if order.UserID == user.ID {
				count++
			}
		}
		users = append(users, map[string]any{"id": user.ID, "name": user.Name, "email": user.Email, "role": user.Role, "transactions": count})
	}
	writeJSON(w, http.StatusOK, users)
}

func (s *Store) adminSalesCSV(w http.ResponseWriter, r *http.Request) {
	if !s.requireAdmin(w, r) {
		return
	}
	if r.Method != http.MethodGet {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="iboutix-sales.csv"`)
	writer := csv.NewWriter(w)
	_ = writer.Write([]string{"event_id", "event_name", "tickets_sold", "transactions", "simulated_revenue"})
	for _, event := range s.events {
		tickets, transactions, revenue := 0, 0, 0
		for _, order := range s.orders {
			if order.EventID == event.ID && order.Status == "confirmed" {
				tickets += order.Quantity
				transactions++
				revenue += order.Total
			}
		}
		name := event.Name
		if len(name) > 0 && strings.ContainsRune("=+-@", []rune(name)[0]) {
			name = "'" + name
		}
		_ = writer.Write([]string{strconv.Itoa(event.ID), name, strconv.Itoa(tickets), strconv.Itoa(transactions), strconv.Itoa(revenue)})
	}
	writer.Flush()
}
