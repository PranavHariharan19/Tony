-- Migration: Add is_active column to routine_tasks so routines can be marked active/inactive
ALTER TABLE public.routine_tasks
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_routine_tasks_active_position
    ON public.routine_tasks(user_id, is_active DESC, position ASC);
