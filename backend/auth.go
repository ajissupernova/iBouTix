package main

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"
)

const passwordIterations = 120000

func pbkdf2(password, salt []byte, iterations int) []byte {
	mac := hmac.New(sha256.New, password)
	mac.Write(salt)
	mac.Write([]byte{0, 0, 0, 1})
	u := mac.Sum(nil)
	result := append([]byte(nil), u...)
	for i := 1; i < iterations; i++ {
		mac = hmac.New(sha256.New, password)
		mac.Write(u)
		u = mac.Sum(nil)
		for j := range result {
			result[j] ^= u[j]
		}
	}
	return result
}

func hashPassword(password string) (string, error) {
	salt := make([]byte, 16)
	if _, err := rand.Read(salt); err != nil {
		return "", err
	}
	sum := pbkdf2([]byte(password), salt, passwordIterations)
	return fmt.Sprintf("pbkdf2-sha256$%d$%s$%s", passwordIterations, hex.EncodeToString(salt), hex.EncodeToString(sum)), nil
}

func verifyPassword(password, encoded string) bool {
	parts := strings.Split(encoded, "$")
	if len(parts) != 4 || parts[0] != "pbkdf2-sha256" {
		return false
	}
	var iterations int
	if _, err := fmt.Sscanf(parts[1], "%d", &iterations); err != nil || iterations < 10000 || iterations > 1000000 {
		return false
	}
	salt, err := hex.DecodeString(parts[2])
	if err != nil {
		return false
	}
	expected, err := hex.DecodeString(parts[3])
	if err != nil {
		return false
	}
	actual := pbkdf2([]byte(password), salt, iterations)
	return len(expected) == len(actual) && subtle.ConstantTimeCompare(expected, actual) == 1
}

func randomToken() (string, error) {
	value := make([]byte, 32)
	if _, err := rand.Read(value); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(value), nil
}

func (s *Store) currentUser(r *http.Request) (User, bool) {
	cookie, err := r.Cookie("iboutix_session")
	if err != nil {
		return User{}, false
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	id, ok := s.sessions[cookie.Value]
	if !ok {
		return User{}, false
	}
	for _, user := range s.users {
		if user.ID == id {
			return user, true
		}
	}
	return User{}, false
}

func (s *Store) setSession(w http.ResponseWriter, user User) {
	token, err := randomToken()
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Sesi gagal dibuat"})
		return
	}
	s.mu.Lock()
	s.sessions[token] = user.ID
	s.mu.Unlock()
	http.SetCookie(w, &http.Cookie{Name: "iboutix_session", Value: token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, Expires: time.Now().Add(24 * time.Hour), MaxAge: 86400})
	writeJSON(w, http.StatusOK, publicUser(user))
}

func publicUser(user User) map[string]any {
	return map[string]any{
		"id": user.ID, "name": user.Name, "email": user.Email, "role": user.Role,
		"avatar": user.Avatar, "phone": user.Phone, "birth_date": user.BirthDate,
		"gender": user.Gender, "identity_no": user.IdentityNo,
	}
}

var (
	avatarDataPattern = regexp.MustCompile(`^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$`)
	phonePattern      = regexp.MustCompile(`^[0-9+\-\s()]{6,20}$`)
	identityPattern   = regexp.MustCompile(`^[A-Za-z0-9\-\s]{6,32}$`)
)

func validAvatar(value string) bool {
	if value == "" {
		return true
	}
	return len(value) <= 350000 && avatarDataPattern.MatchString(value)
}

func validGender(value string) bool {
	return value == "" || value == "Laki-laki" || value == "Perempuan" || value == "Lainnya"
}

func validBirthDate(value string) bool {
	if value == "" {
		return true
	}
	_, err := time.Parse("2006-01-02", value)
	return err == nil
}

func (s *Store) register(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	var input struct {
		Name            string `json:"name"`
		Email           string `json:"email"`
		Password        string `json:"password"`
		ConfirmPassword string `json:"confirm_password"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	input.Name, input.Email = strings.TrimSpace(input.Name), strings.ToLower(strings.TrimSpace(input.Email))
	if len(input.Name) < 2 || len(input.Name) > 80 || !regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`).MatchString(input.Email) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Nama atau format email tidak valid"})
		return
	}
	if len(input.Password) < 8 || len(input.Password) > 128 || input.Password != input.ConfirmPassword {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Password minimal 8 karakter dan harus sama dengan konfirmasi"})
		return
	}
	s.mu.Lock()
	for _, user := range s.users {
		if user.Email == input.Email {
			s.mu.Unlock()
			writeJSON(w, http.StatusConflict, map[string]string{"error": "Email sudah terdaftar"})
			return
		}
	}
	hash, err := hashPassword(input.Password)
	if err != nil {
		s.mu.Unlock()
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Password gagal diproses"})
		return
	}
	nextID := 1
	for _, existing := range s.users {
		if existing.ID >= nextID {
			nextID = existing.ID + 1
		}
	}
	user := User{ID: nextID, Name: input.Name, Email: input.Email, PasswordHash: hash, Role: "user", CreatedAt: time.Now().Format(time.RFC3339)}
	s.users = append(s.users, user)
	if err := s.save("users.json", s.users); err != nil {
		s.users = s.users[:len(s.users)-1]
		s.mu.Unlock()
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Akun gagal disimpan"})
		return
	}
	s.mu.Unlock()
	s.setSession(w, user)
}

func (s *Store) login(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	var input struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	input.Email = strings.ToLower(strings.TrimSpace(input.Email))
	s.mu.Lock()
	var found User
	for _, user := range s.users {
		if user.Email == input.Email {
			found = user
			break
		}
	}
	s.mu.Unlock()
	if found.ID == 0 || !verifyPassword(input.Password, found.PasswordHash) {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "Email atau password salah"})
		return
	}
	s.setSession(w, found)
}

func (s *Store) logout(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	if cookie, err := r.Cookie("iboutix_session"); err == nil {
		s.mu.Lock()
		delete(s.sessions, cookie.Value)
		s.mu.Unlock()
	}
	http.SetCookie(w, &http.Cookie{Name: "iboutix_session", Value: "", Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: -1})
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Store) me(w http.ResponseWriter, r *http.Request) {
	user, ok := s.currentUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "Belum login"})
		return
	}
	writeJSON(w, http.StatusOK, publicUser(user))
}

func (s *Store) profile(w http.ResponseWriter, r *http.Request) {
	user, ok := s.currentUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "Belum login"})
		return
	}
	if r.Method == http.MethodGet {
		writeJSON(w, http.StatusOK, publicUser(user))
		return
	}
	if r.Method != http.MethodPut {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	var input struct {
		Name       string  `json:"name"`
		Email      string  `json:"email"`
		Avatar     *string `json:"avatar"`
		Phone      *string `json:"phone"`
		BirthDate  *string `json:"birth_date"`
		Gender     *string `json:"gender"`
		IdentityNo *string `json:"identity_no"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	input.Name, input.Email = strings.TrimSpace(input.Name), strings.ToLower(strings.TrimSpace(input.Email))
	if len(input.Name) < 2 || !regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`).MatchString(input.Email) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Nama atau email tidak valid"})
		return
	}
	if input.Avatar != nil {
		trimmed := strings.TrimSpace(*input.Avatar)
		if !validAvatar(trimmed) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Foto profil harus PNG, JPG, atau WebP maksimal ~250KB"})
			return
		}
		input.Avatar = &trimmed
	}
	if input.Phone != nil {
		trimmed := strings.TrimSpace(*input.Phone)
		if trimmed != "" && !phonePattern.MatchString(trimmed) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Nomor telepon harus 6 sampai 20 karakter angka"})
			return
		}
		input.Phone = &trimmed
	}
	if input.BirthDate != nil {
		trimmed := strings.TrimSpace(*input.BirthDate)
		if !validBirthDate(trimmed) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Format tanggal lahir harus YYYY-MM-DD"})
			return
		}
		input.BirthDate = &trimmed
	}
	if input.Gender != nil {
		trimmed := strings.TrimSpace(*input.Gender)
		if !validGender(trimmed) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Pilihan jenis kelamin tidak valid"})
			return
		}
		input.Gender = &trimmed
	}
	if input.IdentityNo != nil {
		trimmed := strings.TrimSpace(*input.IdentityNo)
		if trimmed != "" && !identityPattern.MatchString(trimmed) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Nomor identitas harus 6 sampai 32 karakter"})
			return
		}
		input.IdentityNo = &trimmed
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.users {
		if s.users[i].Email == input.Email && s.users[i].ID != user.ID {
			writeJSON(w, http.StatusConflict, map[string]string{"error": "Email sudah digunakan"})
			return
		}
	}
	for i := range s.users {
		if s.users[i].ID == user.ID {
			prev := s.users[i]
			s.users[i].Name, s.users[i].Email = input.Name, input.Email
			if input.Avatar != nil {
				s.users[i].Avatar = *input.Avatar
			}
			if input.Phone != nil {
				s.users[i].Phone = *input.Phone
			}
			if input.BirthDate != nil {
				s.users[i].BirthDate = *input.BirthDate
			}
			if input.Gender != nil {
				s.users[i].Gender = *input.Gender
			}
			if input.IdentityNo != nil {
				s.users[i].IdentityNo = *input.IdentityNo
			}
			if err := s.save("users.json", s.users); err != nil {
				s.users[i] = prev
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Profil gagal disimpan"})
				return
			}
			writeJSON(w, http.StatusOK, publicUser(s.users[i]))
			return
		}
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "Akun tidak ditemukan"})
}

func (s *Store) changePassword(w http.ResponseWriter, r *http.Request) {
	user, ok := s.currentUser(r)
	if !ok {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "Belum login"})
		return
	}
	if r.Method != http.MethodPut {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "Method tidak didukung"})
		return
	}
	var input struct {
		Current  string `json:"current_password"`
		Password string `json:"password"`
		Confirm  string `json:"confirm_password"`
	}
	if !decodeJSON(w, r, &input) {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for i := range s.users {
		if s.users[i].ID != user.ID {
			continue
		}
		if !verifyPassword(input.Current, s.users[i].PasswordHash) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Password saat ini tidak cocok"})
			return
		}
		if len(input.Password) < 8 || len(input.Password) > 128 || input.Password != input.Confirm {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Password baru minimal 8 karakter dan konfirmasinya harus sama"})
			return
		}
		old := s.users[i].PasswordHash
		hash, err := hashPassword(input.Password)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Password gagal diproses"})
			return
		}
		s.users[i].PasswordHash = hash
		if err := s.save("users.json", s.users); err != nil {
			s.users[i].PasswordHash = old
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "Password gagal disimpan"})
			return
		}
		writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
		return
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"error": "Akun tidak ditemukan"})
}
