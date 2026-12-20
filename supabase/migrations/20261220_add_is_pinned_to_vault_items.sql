-- Migration: Add is_pinned column to vault_items so pinned items persist across devices
ALTER TABLE public.vault_items
    ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_vault_items_user_pinned
    ON public.vault_items(user_id, is_pinned DESC, position ASC, created_at DESC);
