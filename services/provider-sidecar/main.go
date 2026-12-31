package main

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type StreamSource struct {
	URL        string `json:"url"`
	DirectURL  string `json:"directUrl"`
	HasReferer bool   `json:"hasReferer"`
	IsM3U8     bool   `json:"isM3U8"`
	Quality    string `json:"quality"`
	Label      string `json:"label,omitempty"`
	Audio      string `json:"audio,omitempty"`
}

type Subtitle struct {
	URL     string `json:"url"`
	Lang    string `json:"lang"`
	Default bool   `json:"default"`
}

type StreamResult struct {
	Engine          string         `json:"engine,omitempty"`
	Provider        string         `json:"provider"`
	ProviderLabel   string         `json:"providerLabel"`
	Audio           string         `json:"audio,omitempty"`
	Sources         []StreamSource `json:"sources"`
	Subtitles       []Subtitle     `json:"subtitles"`
	CandidatesCount int            `json:"candidatesCount,omitempty"`
	HealthScore     int            `json:"healthScore,omitempty"`
}

type SkipMarker struct {
	Type   string  `json:"type"`
	Label  string  `json:"label"`
	Start  float64 `json:"start"`
	End    float64 `json:"end"`
	Source string  `json:"source"`
}

type providerStat struct {
	ID                  string
	Successes           int
	Failures            int
	ConsecutiveFailures int
	EWMALatencyMs       int64
	LastError           string
	CooldownUntil       time.Time
}

type HealthSnapshot struct {
	ID                  string `json:"id"`
	Healthy             bool   `json:"healthy"`
	CoolingDownSec      int    `json:"coolingDownSec"`
	Successes           int    `json:"successes"`
	Failures            int    `json:"failures"`
	ConsecutiveFailures int    `json:"consecutiveFailures"`
	EWMALatencyMs       int64  `json:"ewmaLatencyMs"`
	Score               int    `json:"score"`
	LastError           string `json:"lastError,omitempty"`
}

type HealthTracker struct {
	mu    sync.Mutex
	stats map[string]*providerStat
}

func newHealthTracker() *HealthTracker {
	return &HealthTracker{stats: make(map[string]*providerStat)}
}

func (h *HealthTracker) ensure(id string) *providerStat {
	s, ok := h.stats[id]
	if !ok {
		s = &providerStat{ID: id}
		h.stats[id] = s
	}
	return s
}

func (h *HealthTracker) RecordSuccess(id string, dur time.Duration) {
	h.mu.Lock()
	defer h.mu.Unlock()
	s := h.ensure(id)
	ms := dur.Milliseconds()
	if ms < 0 {
		ms = 0
	}
	s.Successes++
	s.ConsecutiveFailures = 0
	s.CooldownUntil = time.Time{}
	s.LastError = ""
	if s.EWMALatencyMs == 0 {
		s.EWMALatencyMs = ms
	} else {
		s.EWMALatencyMs = int64(float64(s.EWMALatencyMs)*0.7 + float64(ms)*0.3)
	}
}

func (h *HealthTracker) RecordFailure(id string, err error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	s := h.ensure(id)
	s.Failures++
	s.ConsecutiveFailures++
	if err != nil {
		msg := err.Error()
		if len(msg) > 160 {
			msg = msg[:160]
		}
		s.LastError = msg
	}
	if s.ConsecutiveFailures >= 2 {
		exp := s.ConsecutiveFailures - 2
		if exp > 4 {
			exp = 4
		}
		wait := time.Duration(30<<exp) * time.Second
		if wait > 5*time.Minute {
			wait = 5 * time.Minute
		}
		s.CooldownUntil = time.Now().Add(wait)
	}
}

func (h *HealthTracker) IsCoolingDown(id string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	s, ok := h.stats[id]
	return ok && time.Now().Before(s.CooldownUntil)
}

func (h *HealthTracker) Score(id string) int {
	h.mu.Lock()
	defer h.mu.Unlock()
	s, ok := h.stats[id]
	if !ok {
		return 0
	}
	return scoreStat(s, time.Now())
}

func scoreStat(s *providerStat, now time.Time) int {
	if now.Before(s.CooldownUntil) {
		return -1000
	}
	total := s.Successes + s.Failures
	reliability := 0.5
	if total > 0 {
		reliability = float64(s.Successes) / float64(total)
	}
	penalty := float64(s.EWMALatencyMs) / 100.0
	if penalty > 120 {
		penalty = 120
	}
	return int(math.Round(reliability*200 - penalty))
}

func (h *HealthTracker) Snapshot() []HealthSnapshot {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := time.Now()
	out := make([]HealthSnapshot, 0, len(h.stats))
	for _, s := range h.stats {
		cool := 0
		if now.Before(s.CooldownUntil) {
			cool = int(math.Ceil(time.Until(s.CooldownUntil).Seconds()))
		}
		out = append(out, HealthSnapshot{
			ID:                  s.ID,
			Healthy:             cool == 0,
			CoolingDownSec:      cool,
			Successes:           s.Successes,
			Failures:            s.Failures,
			ConsecutiveFailures: s.ConsecutiveFailures,
			EWMALatencyMs:       s.EWMALatencyMs,
			Score:               scoreStat(s, now),
			LastError:           s.LastError,
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Score > out[j].Score })
	return out
}

type cacheEntry[T any] struct {
	exp time.Time
	val T
}

type ttlCache[T any] struct {
	mu    sync.Mutex
	items map[string]cacheEntry[T]
	max   int
}

func newTTLCache[T any](max int) *ttlCache[T] {
	return &ttlCache[T]{items: make(map[string]cacheEntry[T]), max: max}
}

func (c *ttlCache[T]) Get(key string) (T, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.items[key]
	if !ok || time.Now().After(e.exp) {
		delete(c.items, key)
		var zero T
		return zero, false
	}
	return e.val, true
}

func (c *ttlCache[T]) Set(key string, val T, ttl time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.items) >= c.max {
		for k := range c.items {
			delete(c.items, k)
			break
		}
	}
	c.items[key] = cacheEntry[T]{exp: time.Now().Add(ttl), val: val}
}

var (
	qualityRe = regexp.MustCompile(`(?i)(2160p|4k|1080p|720p|480p|360p)`)
	digitsRe  = regexp.MustCompile(`^\d+$`)
	imdbRe    = regexp.MustCompile(`(?i)^tt\d+$`)
	numPRe    = regexp.MustCompile(`(\d{3,4})p?\b`)

	globalHealth = newHealthTracker()
	streamCache  = newTTLCache[StreamResult](300)
	skipCache    = newTTLCache[[]SkipMarker](500)
	malCache     = newTTLCache[string](500)
	httpClient   = &http.Client{Timeout: 8500 * time.Millisecond}
)

func wrapProxy(rawURL, referer, key string) string {
	q := url.Values{}
	q.Set("url", rawURL)
	if referer != "" {
		q.Set("referer", referer)
	}
	if key != "" {
		q.Set("key", key)
	}
	return "/api/anime/proxy?" + q.Encode()
}

func parseQualityHeight(label string) int {
	l := strings.ToLower(label)
	if strings.Contains(l, "4k") || strings.Contains(l, "2160") {
		return 2160
	}
	if strings.Contains(l, "fhd") {
		return 1080
	}
	if strings.Contains(l, "hd") && !strings.Contains(l, "sd") {
		return 720
	}
	if m := numPRe.FindStringSubmatch(l); len(m) > 1 {
		n, _ := strconv.Atoi(m[1])
		return n
	}
	return 0
}

func scoreSource(s StreamSource, prefQ, audio string, isAnime, hasSubs bool, provID string) int {
	h := parseQualityHeight(s.Quality)
	prefH := parseQualityHeight(prefQ)
	qScore := 100
	switch {
	case prefH > 0 && h == prefH:
		qScore = 5000
	case h == 1080:
		qScore = 3000
	case h >= 2160:
		qScore = 2900
	case h > 1080:
		qScore = 2800 + min(h-1080, 99)
	case h == 720:
		qScore = 2500
	case h > 720:
		qScore = 2500 + min(h-720, 99)
	case h > 0:
		qScore = h
	case strings.Contains(strings.ToLower(s.Quality), "auto"):
		qScore = 500
	}
	text := strings.ToLower(s.Audio + " " + s.Label + " " + s.Quality)
	aScore := 0
	if isAnime && audio == "sub" {
		if strings.Contains(text, "sub") || strings.Contains(text, "jpn") || strings.Contains(text, "japanese") {
			aScore = 250
		} else if strings.Contains(text, "dub") {
			aScore = -200
		}
	} else if audio == "dub" {
		if strings.Contains(text, "dub") || strings.Contains(text, "eng") || strings.Contains(text, "dual") {
			aScore = 250
		}
	}
	subBonus := 0
	if hasSubs {
		subBonus = 180
	}
	m3u8Bonus := 0
	if s.IsM3U8 {
		m3u8Bonus = 40
	}
	directBonus := 0
	if s.DirectURL != "" && !s.HasReferer {
		directBonus = 30
	}
	return qScore + aScore + subBonus + globalHealth.Score(provID) + m3u8Bonus + directBonus
}

type providerTask struct {
	id  string
	run func(ctx context.Context) (StreamResult, error)
}

type taskOutcome struct {
	id  string
	res StreamResult
}

func fanOutWithGrace(tasks []providerTask, grace, overall time.Duration) ([]taskOutcome, error) {
	if len(tasks) == 0 {
		return nil, errors.New("no providers configured")
	}
	healthy := make([]providerTask, 0, len(tasks))
	for _, t := range tasks {
		if !globalHealth.IsCoolingDown(t.id) {
			healthy = append(healthy, t)
		}
	}
	if len(healthy) == 0 {
		healthy = tasks
	}

	ctx, cancel := context.WithTimeout(context.Background(), overall)
	defer cancel()

	type msg struct {
		id  string
		res StreamResult
		err error
		dur time.Duration
	}
	ch := make(chan msg, len(healthy))
	for _, t := range healthy {
		t := t
		go func() {
			start := time.Now()
			res, err := t.run(ctx)
			ch <- msg{id: t.id, res: res, err: err, dur: time.Since(start)}
		}()
	}

	var successes []taskOutcome
	var graceTimer *time.Timer
	var graceC <-chan time.Time
	remaining := len(healthy)

	for remaining > 0 {
		select {
		case m := <-ch:
			remaining--
			if m.err == nil && len(m.res.Sources) > 0 {
				globalHealth.RecordSuccess(m.id, m.dur)
				successes = append(successes, taskOutcome{id: m.id, res: m.res})
				if graceTimer == nil {
					graceTimer = time.NewTimer(grace)
					graceC = graceTimer.C
				}
			} else if !errors.Is(m.err, context.Canceled) {
				globalHealth.RecordFailure(m.id, m.err)
			}
		case <-graceC:
			cancel()
			return successes, nil
		case <-ctx.Done():
			cancel()
			if len(successes) > 0 {
				return successes, nil
			}
			return nil, errors.New("all providers timed out or failed")
		}
	}
	if graceTimer != nil {
		graceTimer.Stop()
	}
	if len(successes) == 0 {
		return nil, errors.New("all providers failed")
	}
	return successes, nil
}

func fetchStremio(ctx context.Context, base, tmdbID string, isSeries bool, season, episode int) (StreamResult, error) {
	base = strings.TrimRight(strings.TrimSpace(base), "/")
	if base == "" || tmdbID == "" {
		return StreamResult{}, errors.New("missing stremio url or tmdb id")
	}
	media := "movie"
	idPart := tmdbID
	if !strings.HasPrefix(idPart, "tt") {
		idPart = "tmdb:" + idPart
	}
	streamID := idPart
	if isSeries {
		media = "series"
		streamID = fmt.Sprintf("%s:%d:%d", idPart, season, episode)
	}
	endpoint := fmt.Sprintf("%s/stream/%s/%s.json", base, media, url.PathEscape(streamID))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return StreamResult{}, err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := httpClient.Do(req)
	if err != nil {
		return StreamResult{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return StreamResult{}, fmt.Errorf("stremio http %d", resp.StatusCode)
	}
	var payload struct {
		Streams []struct {
			URL           string            `json:"url"`
			Name          string            `json:"name"`
			Title         string            `json:"title"`
			Description   string            `json:"description"`
			Headers       map[string]string `json:"headers"`
			BehaviorHints struct {
				ProxyHeaders struct {
					Request map[string]string `json:"request"`
				} `json:"proxyHeaders"`
			} `json:"behaviorHints"`
		} `json:"streams"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&payload); err != nil {
		return StreamResult{}, err
	}
	sources := make([]StreamSource, 0, len(payload.Streams))
	for _, s := range payload.Streams {
		if !strings.HasPrefix(strings.ToLower(s.URL), "http") {
			continue
		}
		ref := s.BehaviorHints.ProxyHeaders.Request["Referer"]
		if ref == "" {
			ref = s.BehaviorHints.ProxyHeaders.Request["referer"]
		}
		if ref == "" {
			ref = s.Headers["Referer"]
		}
		if ref == "" {
			ref = s.Headers["referer"]
		}
		meta := s.Name + " " + s.Title + " " + s.Description
		q := "Auto"
		if m := qualityRe.FindString(meta); m != "" {
			q = strings.ReplaceAll(strings.ToUpper(m), "P", "p")
		}
		sources = append(sources, StreamSource{
			URL:        wrapProxy(s.URL, ref, ""),
			DirectURL:  s.URL,
			HasReferer: ref != "",
			IsM3U8:     strings.Contains(s.URL, ".m3u8") || strings.Contains(strings.ToLower(meta), "m3u8"),
			Quality:    q,
			Label:      firstNonEmpty(s.Name, s.Title, q),
			Audio:      meta,
		})
	}
	if len(sources) == 0 {
		return StreamResult{}, errors.New("no playable streams")
	}
	u, _ := url.Parse(base)
	return StreamResult{
		Engine:        "stremio",
		Provider:      "stremio:" + u.Hostname(),
		ProviderLabel: "Stream Addon (Artplayer)",
		Sources:       sources,
		Subtitles:     []Subtitle{},
	}, nil
}

func fetchAnivexa(ctx context.Context, base, provID, label, anilistID, audio string, ep int) (StreamResult, error) {
	endpoint := fmt.Sprintf("%s/watch/%s/%s/%s/%s-%d",
		strings.TrimRight(base, "/"),
		url.PathEscape(provID),
		url.PathEscape(anilistID),
		url.PathEscape(audio),
		url.PathEscape(provID),
		ep,
	)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return StreamResult{}, err
	}
	req.Header.Set("Accept", "application/json")
	resp, err := httpClient.Do(req)
	if err != nil {
		return StreamResult{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return StreamResult{}, fmt.Errorf("%s http %d", provID, resp.StatusCode)
	}
	var data map[string]any
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&data); err != nil {
		return StreamResult{}, err
	}
	raw, _ := data["streams"].([]any)
	if len(raw) == 0 {
		raw, _ = data["sources"].([]any)
	}
	var sources []StreamSource
	var subs []Subtitle
	for _, item := range raw {
		m, ok := item.(map[string]any)
		if !ok {
			continue
		}
		srcURL, _ := m["url"].(string)
		typ, _ := m["type"].(string)
		if srcURL == "" || typ == "embed" || typ == "dash" || strings.Contains(strings.ToLower(srcURL), ".mpd") {
			continue
		}
		ref, _ := m["referer"].(string)
		key, _ := m["playlist_key"].(string)
		if key == "" {
			key, _ = data["playlist_key"].(string)
		}
		q, _ := m["quality"].(string)
		if q == "" {
			q = "Auto"
		}
		isM3U8 := typ == "hls" || strings.Contains(srcURL, ".m3u8") || key != ""
		sources = append(sources, StreamSource{
			URL:        wrapProxy(srcURL, ref, key),
			DirectURL:  srcURL,
			HasReferer: ref != "" || key != "",
			IsM3U8:     isM3U8,
			Quality:    q,
		})
		if subList, ok := m["subtitles"].([]any); ok {
			for _, st := range subList {
				sm, ok := st.(map[string]any)
				if !ok {
					continue
				}
				su, _ := sm["url"].(string)
				if su == "" {
					continue
				}
				lang := firstNonEmpty(strVal(sm["label"]), strVal(sm["lang"]), "English")
				subs = append(subs, Subtitle{
					URL:     wrapProxy(su, ref, ""),
					Lang:    lang,
					Default: strings.Contains(strings.ToLower(lang), "eng"),
				})
			}
		}
	}
	if len(sources) == 0 {
		return StreamResult{}, errors.New("no playable anime streams")
	}
	return StreamResult{
		Provider:      provID,
		ProviderLabel: label,
		Audio:         audio,
		Sources:       sources,
		Subtitles:     subs,
	}, nil
}

func resolveMalID(ctx context.Context, anilistID string) string {
	if !digitsRe.MatchString(anilistID) {
		return ""
	}
	if v, ok := malCache.Get(anilistID); ok {
		return v
	}
	idNum, _ := strconv.Atoi(anilistID)
	body, _ := json.Marshal(map[string]any{
		"query":     "query ($id: Int) { Media(id: $id, type: ANIME) { idMal } }",
		"variables": map[string]any{"id": idNum},
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://graphql.anilist.co", bytes.NewReader(body))
	if err != nil {
		return ""
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := httpClient.Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	var payload struct {
		Data struct {
			Media struct {
				IDMal int `json:"idMal"`
			} `json:"Media"`
		} `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || payload.Data.Media.IDMal == 0 {
		return ""
	}
	malID := strconv.Itoa(payload.Data.Media.IDMal)
	malCache.Set(anilistID, malID, 24*time.Hour)
	return malID
}

func fetchAniSkip(ctx context.Context, malID, anilistID string, ep int, duration float64) []SkipMarker {
	id := malID
	if id == "" {
		id = resolveMalID(ctx, anilistID)
	}
	if !digitsRe.MatchString(id) {
		return nil
	}
	q := url.Values{}
	for _, t := range []string{"op", "mixed-op", "ed", "mixed-ed", "recap"} {
		q.Add("types[]", t)
	}
	if duration > 0 {
		q.Set("episodeLength", strconv.Itoa(int(duration)))
	}
	endpoint := fmt.Sprintf("https://api.aniskip.com/v2/skip-times/%s/%d?%s", id, ep, q.Encode())
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	var payload struct {
		Found   bool `json:"found"`
		Results []struct {
			SkipType string `json:"skipType"`
			Interval struct {
				StartTime float64 `json:"startTime"`
				EndTime   float64 `json:"endTime"`
			} `json:"interval"`
		} `json:"results"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil || !payload.Found {
		return nil
	}
	out := make([]SkipMarker, 0, len(payload.Results))
	for _, r := range payload.Results {
		if r.Interval.EndTime <= r.Interval.StartTime {
			continue
		}
		typ, label := "intro", "Skip Intro"
		raw := strings.ToLower(r.SkipType)
		if strings.Contains(raw, "ed") {
			typ, label = "outro", "Skip Outro"
		} else if strings.Contains(raw, "recap") {
			typ, label = "recap", "Skip Recap"
		}
		out = append(out, SkipMarker{
			Type:   typ,
			Label:  label,
			Start:  math.Round(r.Interval.StartTime*100) / 100,
			End:    math.Round(r.Interval.EndTime*100) / 100,
			Source: "aniskip",
		})
	}
	return out
}

func fetchIntroDB(ctx context.Context, tmdbID, imdbID string, season, episode int) []SkipMarker {
	q := url.Values{}
	if imdbRe.MatchString(imdbID) {
		q.Set("imdb_id", imdbID)
	} else if digitsRe.MatchString(tmdbID) {
		q.Set("tmdb_id", tmdbID)
	} else {
		return nil
	}
	q.Set("season", strconv.Itoa(season))
	q.Set("episode", strconv.Itoa(episode))
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://api.introdb.app/segments?"+q.Encode(), nil)
	if err != nil {
		return nil
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil
	}
	var payload map[string]struct {
		StartSec float64 `json:"start_sec"`
		EndSec   float64 `json:"end_sec"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return nil
	}
	var out []SkipMarker
	for _, kind := range []struct{ k, typ, label string }{
		{"intro", "intro", "Skip Intro"},
		{"recap", "recap", "Skip Recap"},
		{"outro", "outro", "Skip Outro"},
	} {
		if seg, ok := payload[kind.k]; ok && seg.EndSec > seg.StartSec {
			out = append(out, SkipMarker{
				Type:   kind.typ,
				Label:  kind.label,
				Start:  seg.StartSec,
				End:    seg.EndSec,
				Source: "introdb",
			})
		}
	}
	return out
}

func requireKey(next http.HandlerFunc) http.HandlerFunc {
	secret := strings.TrimSpace(os.Getenv("PROVIDER_SERVICE_KEY"))
	return func(w http.ResponseWriter, r *http.Request) {
		if secret != "" {
			got := r.Header.Get("X-CineBase-Key")
			if subtle.ConstantTimeCompare([]byte(got), []byte(secret)) != 1 {
				writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "unauthorized"})
				return
			}
		}
		next(w, r)
	}
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return v
		}
	}
	return ""
}

func strVal(v any) string {
	s, _ := v.(string)
	return s
}

func main() {
	port := firstNonEmpty(os.Getenv("PORT"), "8080")
	mux := http.NewServeMux()

	mux.HandleFunc("/v1/health", func(w http.ResponseWriter, r *http.Request) {
		secret := strings.TrimSpace(os.Getenv("PROVIDER_SERVICE_KEY"))
		if secret != "" && subtle.ConstantTimeCompare([]byte(r.Header.Get("X-CineBase-Key")), []byte(secret)) != 1 {
			writeJSON(w, http.StatusOK, map[string]any{"ok": true})
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "providers": globalHealth.Snapshot()})
	})

	mux.HandleFunc("/v1/streams", requireKey(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		mode := strings.ToLower(firstNonEmpty(q.Get("mode"), "movie"))
		prefQ := q.Get("quality")
		season, _ := strconv.Atoi(q.Get("season"))
		if season < 1 {
			season = 1
		}
		episode, _ := strconv.Atoi(q.Get("episode"))
		if episode < 1 {
			episode = 1
		}
		audio := "sub"
		if q.Get("audio") == "dub" {
			audio = "dub"
		}
		cacheKey := fmt.Sprintf("%s:%s:%s:%d:%d:%s:%s", mode, q.Get("tmdbId"), q.Get("anilistId"), season, episode, audio, prefQ)
		if hit, ok := streamCache.Get(cacheKey); ok {
			writeJSON(w, http.StatusOK, hit)
			return
		}

		var tasks []providerTask
		isAnime := mode == "anime"
		if isAnime {
			base := strings.TrimSpace(os.Getenv("ANIVEXA_URL"))
			aid := q.Get("anilistId")
			if base != "" && digitsRe.MatchString(aid) {
				for _, p := range [][2]string{
					{"anizone", "Server 2"}, {"anikoto", "Server 3"}, {"anipm", "Server 4"},
					{"animegg", "Server 5"}, {"animedunya", "Server 6"}, {"aniwaves", "Server 7"},
				} {
					pid, plabel := p[0], p[1]
					tasks = append(tasks, providerTask{
						id: "anivexa:" + pid,
						run: func(ctx context.Context) (StreamResult, error) {
							return fetchAnivexa(ctx, base, pid, plabel, aid, audio, episode)
						},
					})
				}
			}
		} else {
			for i, raw := range strings.Split(os.Getenv("STREAM_API_URL"), ",") {
				addon := strings.TrimSpace(raw)
				if addon == "" {
					continue
				}
				id := fmt.Sprintf("stremio:%d", i)
				if u, err := url.Parse(addon); err == nil && u.Hostname() != "" {
					id = "stremio:" + u.Hostname()
				}
				tid := q.Get("tmdbId")
				isSeries := mode == "series" || mode == "tv"
				tasks = append(tasks, providerTask{
					id: id,
					run: func(ctx context.Context) (StreamResult, error) {
						return fetchStremio(ctx, addon, tid, isSeries, season, episode)
					},
				})
			}
		}

		outcomes, err := fanOutWithGrace(tasks, time.Second, 9500*time.Millisecond)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
			return
		}
		sort.Slice(outcomes, func(i, j int) bool {
			si := scoreSource(outcomes[i].res.Sources[0], prefQ, audio, isAnime, len(outcomes[i].res.Subtitles) > 0, outcomes[i].id)
			sj := scoreSource(outcomes[j].res.Sources[0], prefQ, audio, isAnime, len(outcomes[j].res.Subtitles) > 0, outcomes[j].id)
			return si > sj
		})
		winner := outcomes[0].res
		seen := map[string]bool{}
		var merged []StreamSource
		var mergedSubs []Subtitle
		for _, o := range outcomes {
			for _, s := range o.res.Sources {
				k := firstNonEmpty(s.DirectURL, s.URL)
				if seen[k] {
					continue
				}
				seen[k] = true
				merged = append(merged, s)
			}
			mergedSubs = append(mergedSubs, o.res.Subtitles...)
		}
		sort.Slice(merged, func(i, j int) bool {
			return scoreSource(merged[i], prefQ, audio, isAnime, len(mergedSubs) > 0, outcomes[0].id) >
				scoreSource(merged[j], prefQ, audio, isAnime, len(mergedSubs) > 0, outcomes[0].id)
		})
		winner.Sources = merged
		winner.Subtitles = mergedSubs
		winner.CandidatesCount = len(outcomes)
		winner.HealthScore = globalHealth.Score(outcomes[0].id)
		streamCache.Set(cacheKey, winner, 5*time.Minute)
		writeJSON(w, http.StatusOK, winner)
	}))

	mux.HandleFunc("/v1/skip", requireKey(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		season, _ := strconv.Atoi(q.Get("season"))
		if season < 1 {
			season = 1
		}
		episode, _ := strconv.Atoi(q.Get("episode"))
		if episode < 1 {
			episode = 1
		}
		dur, _ := strconv.ParseFloat(q.Get("duration"), 64)
		typ := strings.ToLower(q.Get("type"))
		aid := q.Get("anilistId")
		mid := q.Get("malId")
		tid := q.Get("tmdbId")
		imdb := q.Get("imdbId")
		key := fmt.Sprintf("%s:%s:%s:%s:%d:%d", typ, aid, mid, firstNonEmpty(imdb, tid), season, episode)
		if hit, ok := skipCache.Get(key); ok {
			writeJSON(w, http.StatusOK, map[string]any{"markers": hit})
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
		defer cancel()
		var out []SkipMarker
		var mu sync.Mutex
		var wg sync.WaitGroup
		if typ == "anime" || aid != "" || mid != "" {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if m := fetchAniSkip(ctx, mid, aid, episode, dur); len(m) > 0 {
					mu.Lock()
					out = append(out, m...)
					mu.Unlock()
				}
			}()
		}
		if tid != "" || imdb != "" {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if m := fetchIntroDB(ctx, tid, imdb, season, episode); len(m) > 0 {
					mu.Lock()
					out = append(out, m...)
					mu.Unlock()
				}
			}()
		}
		wg.Wait()
		sort.Slice(out, func(i, j int) bool { return out[i].Start < out[j].Start })
		skipCache.Set(key, out, 6*time.Hour)
		writeJSON(w, http.StatusOK, map[string]any{"markers": out})
	}))

	log.Printf("cinebase-provider-sidecar listening on :%s", port)
	if err := http.ListenAndServe(":"+port, mux); err != nil {
		log.Fatal(err)
	}
}
