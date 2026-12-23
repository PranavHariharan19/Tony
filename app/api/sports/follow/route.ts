import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { normalizeAndValidateIcsUrl } from "@/lib/ics-parser";
import { normalizeSportKey } from "@/lib/sports-catalog";

async function getSupabaseServerClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        },
      },
    }
  );
}

const ALLOWED_PROVIDERS = new Set([
  "espn",
  "thesportsdb",
  "ergast",
  "cricbuzz",
  "ics",
]);

export async function POST(request: NextRequest) {
  try {
    const supabase = await getSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please sign in." }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const entityName = typeof body?.entity_name === "string" ? body.entity_name.trim() : "";
    const sport = normalizeSportKey(typeof body?.sport === "string" ? body.sport : "other");
    const provider = typeof body?.provider === "string" ? body.provider.trim().toLowerCase() : "";
    let externalId = typeof body?.external_id === "string" ? body.external_id.trim() : "";

    if (!entityName) {
      return NextResponse.json({ error: "Entity name is required." }, { status: 400 });
    }
    if (!ALLOWED_PROVIDERS.has(provider)) {
      return NextResponse.json({ error: "Unsupported data provider." }, { status: 400 });
    }
    if (!externalId) {
      return NextResponse.json({ error: "External source identifier is required." }, { status: 400 });
    }

    if (provider === "ics") {
      try {
        externalId = normalizeAndValidateIcsUrl(externalId).toString();
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof Error ? err.message : "Invalid .ics URL." },
          { status: 400 }
        );
      }
    }

    // Prevent duplicates for the same user (case-insensitive name + sport)
    const { data: existingRows } = await supabase
      .from("favorite_entities")
      .select("id, entity_name, sport, user_id")
      .or(`user_id.eq.${user.id},user_id.is.null`)
      .ilike("entity_name", entityName);

    const duplicate = (existingRows || []).find(
      (row) =>
        (row.entity_name || "").toLowerCase() === entityName.toLowerCase() &&
        normalizeSportKey(row.sport) === sport
    );
    if (duplicate) {
      return NextResponse.json(
        { error: `You are already following ${duplicate.entity_name}.` },
        { status: 409 }
      );
    }

    // 1. Insert favorite_entities row
    const { data: createdEntity, error: entityError } = await supabase
      .from("favorite_entities")
      .insert({
        user_id: user.id,
        entity_name: entityName,
        sport,
      })
      .select("id, user_id, sport, entity_name")
      .single();

    if (entityError || !createdEntity) {
      return NextResponse.json(
        { error: entityError?.message || "Failed to save followed team." },
        { status: 400 }
      );
    }

    // 2. Insert entity_sources mapping row
    const { error: sourceError } = await supabase.from("entity_sources").insert({
      favorite_entity_id: createdEntity.id,
      provider,
      external_id: externalId,
    });

    if (sourceError) {
      // Roll back parent favorite_entities row to keep DB clean
      await supabase
        .from("favorite_entities")
        .delete()
        .eq("id", createdEntity.id)
        .eq("user_id", user.id);

      const hint =
        sourceError.code === "42501" || /row-level security/i.test(sourceError.message)
          ? " (Run supabase/migrations/20261223_allow_user_entity_sources_writes.sql in Supabase SQL Editor.)"
          : "";
      return NextResponse.json(
        { error: `${sourceError.message}${hint}` },
        { status: 403 }
      );
    }

    return NextResponse.json(
      {
        entity: {
          ...createdEntity,
          id: String(createdEntity.id),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const supabase = await getSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized. Please sign in." }, { status: 401 });
    }

    const id = request.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing entity id." }, { status: 400 });
    }

    // Confirm ownership before deleting sources
    const { data: target, error: lookupError } = await supabase
      .from("favorite_entities")
      .select("id, user_id")
      .eq("id", id)
      .single();

    if (lookupError || !target) {
      return NextResponse.json({ error: "Entity not found." }, { status: 404 });
    }

    if (target.user_id !== user.id) {
      return NextResponse.json(
        { error: "Built-in global teams cannot be removed." },
        { status: 403 }
      );
    }

    await supabase.from("entity_sources").delete().eq("favorite_entity_id", id);

    const { error: deleteError } = await supabase
      .from("favorite_entities")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    if (deleteError) {
      return NextResponse.json({ error: deleteError.message }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}
