import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import type { ChatMessage } from '../types';

interface InGameChatDrawerProps {
  isOpen: boolean;
  roomCode: string;
  playerId: string | null;
  peerName: string | null;
  messages: ChatMessage[];
  onClose: () => void;
  onSend: (text: string) => void;
}

const QUICK_REPLIES = ['Ready!', 'Start!', 'Rematch?', 'GG!', 'Hold on', 'Nice!'];

function formatTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export const InGameChatDrawer: React.FC<InGameChatDrawerProps> = React.memo(
  ({ isOpen, roomCode, playerId, peerName, messages, onClose, onSend }) => {
    const [draft, setDraft] = useState('');
    const listEndRef = useRef<HTMLDivElement | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
      if (isOpen) {
        listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      }
    }, [isOpen, messages.length]);

    useEffect(() => {
      if (!isOpen) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          onClose();
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const handleSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const trimmed = draft.trim();
      if (!trimmed) return;
      onSend(trimmed);
      setDraft('');
    };

    const handleQuickSend = (text: string) => {
      onSend(text);
    };

    return (
      <div
        className="fixed inset-0 z-[60] flex items-end justify-center sm:items-end sm:justify-end sm:p-5 pointer-events-none"
        role="dialog"
        aria-label="Room Chat"
      >
        {/* Subtle click-outside backdrop on mobile so players can dismiss with one tap */}
        <button
          type="button"
          aria-label="Close chat backdrop"
          onClick={onClose}
          className="fixed inset-0 bg-black/25 sm:bg-transparent pointer-events-auto cursor-default"
        />

        <div className="relative z-10 pointer-events-auto w-full sm:w-[370px] max-h-[58vh] sm:max-h-[460px] flex flex-col rounded-t-2xl sm:rounded-2xl bg-[#FAF9F6] border border-[#D4D0C5] shadow-[0_-12px_36px_rgba(24,26,28,0.22)] sm:shadow-[0_18px_48px_rgba(24,26,28,0.26)] overflow-hidden pb-safe sm:pb-0">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 px-4 py-3 bg-[#E8E5DC] border-b border-[#D4D0C5]">
            <div className="flex items-center gap-2 min-w-0">
              <MessageSquare className="w-4 h-4 text-[#9A214A] shrink-0" />
              <div className="min-w-0">
                <h2 className="font-display font-bold text-sm text-[#1A1C1E] leading-tight truncate">
                  {peerName ? `Chat with ${peerName}` : 'Room Chat'}
                </h2>
                <p className="text-[11px] font-mono text-[#5A5D62] leading-tight">
                  Room {roomCode}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close chat"
              className="min-w-[36px] min-h-[36px] rounded-lg bg-[#FAF9F6] border border-[#D4D0C5] text-[#1A1C1E] hover:bg-white inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Message Feed */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2 min-h-[140px]">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-6 px-4">
                <p className="text-xs font-medium text-[#3F4247]">
                  Chat right here while you play.
                </p>
                <p className="mt-1 text-[11px] text-[#70747A]">
                  Tap a quick reply below or type a message—no need to leave the game.
                </p>
              </div>
            ) : (
              messages.map((m) => {
                const isMine = playerId !== null && m.senderId === playerId;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[84%] rounded-xl px-3 py-2 text-xs leading-snug break-words ${
                        isMine
                          ? 'bg-[#9A214A] text-white rounded-br-sm'
                          : 'bg-[#EDEAE2] text-[#1A1C1E] border border-[#DFDCD4] rounded-bl-sm'
                      }`}
                    >
                      {!isMine && (
                        <span className="block text-[10px] font-semibold text-[#5A5D62] mb-0.5">
                          {m.senderName}
                        </span>
                      )}
                      <span>{m.text}</span>
                    </div>
                    <span className="mt-0.5 px-1 text-[10px] font-mono text-[#70747A]">
                      {formatTime(m.timestamp)}
                    </span>
                  </div>
                );
              })
            )}
            <div ref={listEndRef} />
          </div>

          {/* One-Tap Quick Replies (great for phones without pulling up the keyboard) */}
          <div className="px-3 pt-2 pb-1.5 border-t border-[#E6E3DA] bg-[#F4F2EC] flex items-center gap-1.5 overflow-x-auto">
            {QUICK_REPLIES.map((phrase) => (
              <button
                key={phrase}
                type="button"
                onClick={() => handleQuickSend(phrase)}
                className="min-h-[30px] px-2.5 py-1 rounded-md bg-white border border-[#D4D0C5] text-[11px] font-medium text-[#1A1C1E] hover:border-[#9A214A] hover:text-[#9A214A] active:bg-[#EDEAE2] whitespace-nowrap shrink-0 cursor-pointer"
              >
                {phrase}
              </button>
            ))}
          </div>

          {/* Input Composer */}
          <form
            onSubmit={handleSubmit}
            className="p-2.5 bg-[#FAF9F6] border-t border-[#DFDCD4] flex items-center gap-2"
          >
            <input
              ref={inputRef}
              type="text"
              value={draft}
              maxLength={240}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Message your friend…"
              enterKeyHint="send"
              className="flex-1 min-h-[42px] px-3 py-2 rounded-lg bg-white border border-[#D4D0C5] text-sm sm:text-xs text-[#1A1C1E] placeholder:text-[#7A7E85] focus:outline-none focus:border-[#9A214A]"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              aria-label="Send message"
              className="min-h-[42px] min-w-[44px] px-3 rounded-lg bg-[#9A214A] text-white hover:bg-[#B22757] disabled:opacity-45 inline-flex items-center justify-center cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    );
  }
);

InGameChatDrawer.displayName = 'InGameChatDrawer';
