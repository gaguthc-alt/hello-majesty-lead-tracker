-- Supports a single indexed lookup for the newest message in each conversation.
create index if not exists idx_chat_messages_conversation_latest
on public.chat_messages (conversation_id, created_at desc, id desc);
