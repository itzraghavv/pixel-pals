package realtime

import (
	"context"
	"errors"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/itzraghavv/pixel-pals/backend/internal/activity"
	"github.com/itzraghavv/pixel-pals/backend/internal/aihost"
	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
)

const (
	// hostID cannot collide with a person, whose ID is a UUID.
	hostID   = "ai-host"
	hostName = "Host"
	hostCall = "@host"

	hostHistory     = 30
	hostHistoryAge  = 24 * time.Hour
	hostTimeout     = 30 * time.Second
	maxHostReply    = 800
	maxHostInFlight = 4
	hostWelcome     = "I'm the AI host. Start a message to everyone with @host to ask who's here, what you missed, or for an icebreaker. When someone does, messages to everyone from the last 24 hours are sent to Anthropic's Claude to write the answer. Nearby and direct messages never are."
	hostBusyText    = "I'm still answering another question. Ask me again in a moment."
	hostTooSoonText = "Give me a few seconds before your next question."
	hostPersonText  = "You've had all your answers for today. Ask me again tomorrow."
	hostSpentText   = "I've reached my limit for today. Try me again tomorrow."
	hostFailedText  = "Sorry, I couldn't answer that just now."
	hostRefusedText = "Sorry, I can't help with that one."
)

// HostModel writes the AI host's replies.
type HostModel interface {
	Answer(context.Context, aihost.Question) (aihost.Answer, error)
}

// HostBudget decides whether a question may be paid for.
type HostBudget interface {
	Claim(ctx context.Context, userID string) (activity.HostClaim, error)
}

// hostQuestion returns what was asked, if a message is addressed to the host.
func hostQuestion(text string) (string, bool) {
	if len(text) < len(hostCall) || !strings.EqualFold(text[:len(hostCall)], hostCall) {
		return "", false
	}
	rest := text[len(hostCall):]
	if next, _ := utf8.DecodeRuneInString(rest); rest != "" && (unicode.IsLetter(next) || unicode.IsDigit(next) || next == '_' || next == '-') {
		return "", false
	}
	return strings.TrimSpace(strings.TrimLeft(rest, ",:")), true
}

func hostMessage(channel, to, text string) chatMessage {
	return chatMessage{
		ID: service.ID(), Channel: channel, UserID: hostID, Username: hostName,
		To: to, Text: text, Time: time.Now().UTC().Truncate(time.Millisecond),
	}
}

// hostTell sends one person a message that nobody else sees. It costs nothing.
func (r *room) hostTell(c *client, text string) {
	if player, exists := r.players[c.UserID]; exists && player.client == c {
		r.sendTo([]string{c.UserID}, message{"chat", hostMessage(channelDirect, c.UserID, text)})
	}
}

// hostGreet marks the greeting's ID, so that a client that reconnects can keep the
// one it has. The ID still sorts by send time.
func (r *room) hostGreet(c *client) {
	greeting := hostMessage(channelDirect, c.UserID, "Hi "+c.Username+"! "+hostWelcome)
	greeting.ID += "-welcome"
	r.sendTo([]string{c.UserID}, message{"chat", greeting})
}

// hostSay answers in the space chat. Replies are live only and not kept in chat history.
func (r *room) hostSay(text string) {
	r.broadcast("", message{"chat", hostMessage(channelSpace, "", text)})
	r.record(activity.ReplayEvent{Type: "chat", User: &activity.ReplayUser{UserID: hostID, Username: hostName}, Text: text})
}

// askHost runs on the connection goroutine. The model is called on its own
// goroutine, so a slow answer holds up neither the room nor the person asking.
func (s *Server) askHost(r *room, spaceID string, c *client, text string) {
	question, ok := hostQuestion(text)
	if !ok || s.options.Host == nil || s.options.HostBudget == nil {
		return
	}
	var present []string
	accepted := false
	r.call(s.ctx, func() {
		if player, exists := r.players[c.UserID]; !exists || player.client != c {
			return
		}
		if r.hostBusy {
			r.hostTell(c, hostBusyText)
			return
		}
		r.hostBusy, accepted = true, true
		for _, player := range r.players {
			present = append(present, player.client.Username)
		}
		slices.Sort(present)
	})
	if !accepted {
		return
	}
	// Counted before this connection is done, so Shutdown cannot miss it.
	s.hostWork.Add(1)
	go func() {
		defer s.hostWork.Done()
		defer r.call(s.ctx, func() { r.hostBusy = false })
		s.answer(r, spaceID, c, question, aihost.Question{Asker: c.Username, Text: question, Present: present})
	}()
}

func (s *Server) answer(r *room, spaceID string, c *client, sent string, question aihost.Question) {
	ctx, cancel := context.WithTimeout(s.ctx, hostTimeout)
	defer cancel()
	tell := func(outcome, text string) {
		s.metrics.host.WithLabelValues(outcome).Inc()
		r.call(s.ctx, func() { r.hostTell(c, text) })
	}
	select {
	case s.hostSlots <- struct{}{}:
		defer func() { <-s.hostSlots }()
	default:
		tell("busy", hostBusyText)
		return
	}
	// Without a working budget nothing is spent.
	claim, err := s.options.HostBudget.Claim(ctx, c.UserID)
	if err != nil {
		s.log.Warn("could not check the AI host budget", "error", err)
		tell("failed", hostFailedText)
		return
	}
	switch claim {
	case activity.HostTooSoon:
		tell("too-soon", hostTooSoonText)
		return
	case activity.HostPersonSpent:
		tell("person-spent", hostPersonText)
		return
	case activity.HostSpent:
		tell("spent", hostSpentText)
		return
	}
	rows, err := s.repo.ListChatMessages(ctx, db.ListChatMessagesParams{SpaceID: spaceID, Limit: hostHistory})
	if err != nil {
		s.log.Warn("could not load chat for the AI host", "space_id", spaceID, "error", err)
		tell("failed", hostFailedText)
		return
	}
	question.Now = time.Now().UTC()
	question.History = make([]aihost.Line, 0, len(rows))
	for i := len(rows) - 1; i >= 0; i-- { // Rows come newest first.
		row := rows[i]
		// The question itself may already be saved; it is sent separately.
		if asked, ok := hostQuestion(row.Body); i == 0 && ok && asked == sent && row.UserID == c.UserID {
			continue
		}
		if question.Now.Sub(row.CreatedAt.Time) > hostHistoryAge {
			continue
		}
		question.History = append(question.History, aihost.Line{Name: row.Username, Text: row.Body, Time: row.CreatedAt.Time.UTC()})
	}
	answer, err := s.options.Host.Answer(ctx, question)
	s.log.Info("AI host called", "space_id", spaceID, "user_id", c.UserID,
		"input_tokens", answer.InputTokens, "output_tokens", answer.OutputTokens)
	switch {
	case errors.Is(err, aihost.ErrRefused):
		tell("refused", hostRefusedText)
		return
	case err != nil:
		s.log.Error("AI host call failed", "space_id", spaceID, "error", err)
		tell("failed", hostFailedText)
		return
	}
	reply := cleanChat(answer.Text)
	if runes := []rune(reply); len(runes) > maxHostReply {
		reply = string(runes[:maxHostReply]) + "…"
	}
	if reply == "" {
		tell("failed", hostFailedText)
		return
	}
	s.metrics.host.WithLabelValues("answered").Inc()
	r.call(s.ctx, func() { r.hostSay(reply) })
}
