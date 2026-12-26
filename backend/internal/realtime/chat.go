package realtime

import (
	"context"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/itzraghavv/pixel-pals/backend/internal/service"
	"github.com/itzraghavv/pixel-pals/backend/internal/store/db"
	"github.com/jackc/pgx/v5/pgtype"
)

const (
	channelSpace  = "space"
	channelNearby = "nearby"
	channelDirect = "direct"

	maxChatRunes     = 500
	chatQueueSize    = 1024
	maxChatPerSpace  = chatQueueSize / 4 // so one busy space cannot fill the queue
	maxChatBatch     = 128
	chatWriteTimeout = 2 * time.Second
	chatDrainTimeout = 5 * time.Second
)

type chatRequest struct {
	Text    string `json:"text"`
	Channel string `json:"channel"`
	To      string `json:"to"`
}

type chatMessage struct {
	ID       string    `json:"id"`
	Channel  string    `json:"channel"`
	UserID   string    `json:"userId"`
	Username string    `json:"username"`
	To       string    `json:"to,omitempty"`
	Text     string    `json:"text"`
	Time     time.Time `json:"ts"`
}

// normalize cleans the text and defaults the channel. It reports whether the request is valid.
func (c *chatRequest) normalize() bool {
	c.Text = cleanChat(c.Text)
	if c.Channel == "" {
		c.Channel = channelSpace
	}
	switch c.Channel {
	case channelSpace, channelNearby:
		c.To = ""
	case channelDirect:
		if c.To == "" {
			return false
		}
	default:
		return false
	}
	return c.Text != "" && utf8.RuneCountInString(c.Text) <= maxChatRunes
}

// cleanChat turns tabs into spaces, then drops control characters (PostgreSQL rejects NUL) and bidirectional
// overrides that can disguise text. Markup stays intact: clients render plain text.
func cleanChat(text string) string {
	return strings.TrimSpace(strings.Map(func(r rune) rune {
		if r == '\t' {
			return ' '
		}
		if (unicode.IsControl(r) && r != '\n') || (r >= 0x202A && r <= 0x202E) || (r >= 0x2066 && r <= 0x2069) {
			return -1
		}
		return r
	}, text))
}

func (r *room) chat(c *client, in chatRequest) {
	player, exists := r.players[c.UserID]
	if !exists || player.client != c {
		return
	}
	chat := chatMessage{
		ID: service.ID(), Channel: in.Channel, UserID: c.UserID, Username: c.Username,
		To: in.To, Text: in.Text, Time: time.Now().UTC().Truncate(time.Millisecond),
	}
	msg := message{"chat", chat}
	switch in.Channel {
	case channelNearby:
		r.sendTo(append([]string{c.UserID}, player.proximity.Peers...), msg)
	case channelDirect:
		if _, online := r.players[in.To]; !online || in.To == c.UserID {
			r.sendTo([]string{c.UserID}, message{"error", map[string]string{
				"code": "recipient-unavailable", "message": "Recipient is not in this space",
			}})
			return
		}
		r.sendTo([]string{c.UserID, in.To}, msg)
	default:
		r.broadcast("", msg)
		if r.saveChat != nil {
			r.saveChat(chat)
		}
		r.earnChat(c)
		r.recordChat(c, chat.Text)
	}
}

func (r *room) sendTo(ids []string, msg message) {
	for _, id := range ids {
		if player, exists := r.players[id]; exists && !r.send(player.client, msg) {
			r.leave(player.client)
		}
	}
}

type chatRecord struct {
	spaceID string
	chatMessage
}

// queueChat never blocks a room on PostgreSQL: a full queue loses history, not live delivery.
func (s *Server) queueChat(record chatRecord) {
	s.chatMu.Lock()
	defer s.chatMu.Unlock()
	if s.chatQueued[record.spaceID] < maxChatPerSpace {
		select {
		case s.chats <- record:
			s.chatQueued[record.spaceID]++
			return
		default:
		}
	}
	s.metrics.chatLost.Inc()
	s.log.Warn("chat history queue full", "space_id", record.spaceID)
}

// writeChats persists messages in order until Shutdown closes the queue. Whatever has
// queued up is written together, with one insert and one trim for each space.
func (s *Server) writeChats() {
	defer close(s.chatsDone)
	for record := range s.chats {
		batch := []chatRecord{record}
	drain:
		for len(batch) < maxChatBatch {
			select {
			case next, open := <-s.chats:
				if !open {
					break drain
				}
				batch = append(batch, next)
			default:
				break drain
			}
		}
		var order []string
		spaces := make(map[string]*db.CreateChatMessagesParams)
		for _, record := range batch {
			messages := spaces[record.spaceID]
			if messages == nil {
				messages = &db.CreateChatMessagesParams{SpaceID: record.spaceID}
				spaces[record.spaceID] = messages
				order = append(order, record.spaceID)
			}
			messages.Ids = append(messages.Ids, record.ID)
			messages.UserIds = append(messages.UserIds, record.UserID)
			messages.Bodies = append(messages.Bodies, record.Text)
			messages.CreatedAts = append(messages.CreatedAts, pgtype.Timestamptz{Time: record.Time, Valid: true})
		}
		for _, spaceID := range order {
			s.writeSpaceChats(*spaces[spaceID])
		}
	}
}

func (s *Server) writeSpaceChats(messages db.CreateChatMessagesParams) {
	spaceID, count := messages.SpaceID, len(messages.Ids)
	ctx, cancel := context.WithTimeout(s.chatCtx, chatWriteTimeout)
	defer cancel()
	if err := s.repo.CreateChatMessages(ctx, messages); err != nil {
		s.metrics.chatLost.Add(float64(count))
		s.log.Error("could not save chat messages", "space_id", spaceID, "count", count, "error", err)
	} else if err = s.repo.TrimChatMessages(ctx, spaceID); err != nil {
		s.log.Warn("could not trim chat history", "space_id", spaceID, "error", err)
	}
	s.chatMu.Lock()
	defer s.chatMu.Unlock()
	if s.chatQueued[spaceID] -= count; s.chatQueued[spaceID] <= 0 {
		delete(s.chatQueued, spaceID)
	}
}

// drainChats runs after every room has stopped, so nothing can still queue messages.
func (s *Server) drainChats() {
	timer := time.AfterFunc(chatDrainTimeout, s.cancelChats)
	defer timer.Stop()
	defer s.cancelChats()
	close(s.chats)
	<-s.chatsDone
}
