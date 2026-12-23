-- Allow authenticated users to create, update, and delete entity_sources
-- belonging to their own favorite_entities rows.
-- Run this in your Supabase Project's SQL Editor (Dashboard -> SQL Editor).

ALTER TABLE public.entity_sources ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can insert own entity sources" ON public.entity_sources;
DROP POLICY IF EXISTS "Users can update own entity sources" ON public.entity_sources;
DROP POLICY IF EXISTS "Users can delete own entity sources" ON public.entity_sources;

CREATE POLICY "Users can insert own entity sources"
    ON public.entity_sources
    FOR INSERT
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.favorite_entities fe
            WHERE fe.id = entity_sources.favorite_entity_id
              AND fe.user_id = auth.uid()
        )
    );

CREATE POLICY "Users can update own entity sources"
    ON public.entity_sources
    FOR UPDATE
    USING (
        EXISTS (
            SELECT 1
            FROM public.favorite_entities fe
            WHERE fe.id = entity_sources.favorite_entity_id
              AND fe.user_id = auth.uid()
        )
    );

CREATE POLICY "Users can delete own entity sources"
    ON public.entity_sources
    FOR DELETE
    USING (
        EXISTS (
            SELECT 1
            FROM public.favorite_entities fe
            WHERE fe.id = entity_sources.favorite_entity_id
              AND fe.user_id = auth.uid()
        )
    );
