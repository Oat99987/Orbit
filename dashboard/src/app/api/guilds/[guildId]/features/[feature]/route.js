import { NextResponse } from 'next/server';
import { FEATURE_MAP } from '@orbit/shared';
import { requireApiGuild, badRequest, serverError } from '@/lib/api.js';
import { getStore } from '@/lib/store.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function coerceValue(field, raw) {
  switch (field.type) {
    case 'boolean':
      return Boolean(raw);
    case 'number': {
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new Error(`${field.label} must be a number`);
      const min = field.min ?? -Infinity;
      const max = field.max ?? Infinity;
      return Math.min(max, Math.max(min, value));
    }
    case 'select': {
      const allowed = new Set((field.options || []).map((option) => option.value));
      const value = String(raw ?? '');
      if (allowed.size && !allowed.has(value)) throw new Error(`${field.label} has an invalid value`);
      return value;
    }
    case 'channel':
    case 'role':
      return raw ? String(raw).slice(0, 40) : null;
    case 'roles':
    case 'channels':
      return Array.isArray(raw)
        ? [...new Set(raw.map((value) => String(value).slice(0, 40)).filter(Boolean))].slice(0, 100)
        : [];
    case 'color': {
      const value = String(raw || '');
      if (!/^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(value)) throw new Error(`${field.label} must be a hex colour`);
      return value;
    }
    default:
      return String(raw ?? '').slice(0, field.maxLength || 8000);
  }
}

export async function PATCH(request, context) {
  const { guildId, feature } = await context.params;
  const auth = await requireApiGuild(guildId);
  if (auth.response) return auth.response;

  const definition = FEATURE_MAP[feature];
  if (!definition) return badRequest('Unknown feature');

  let body;
  try {
    body = await request.json();
  } catch {
    return badRequest('Expected a JSON body');
  }

  if (body.enabled !== undefined && typeof body.enabled !== 'boolean') {
    return badRequest('`enabled` must be true or false');
  }
  if (body.settings !== undefined && (typeof body.settings !== 'object' || body.settings === null || Array.isArray(body.settings))) {
    return badRequest('`settings` must be an object');
  }

  const fields = new Map(definition.settings.map((field) => [field.key, field]));
  let nextSettings = {};
  try {
    for (const [key, raw] of Object.entries(body.settings || {})) {
      const field = fields.get(key);
      if (!field) return badRequest(`Unknown setting "${key}"`);
      nextSettings[key] = coerceValue(field, raw);
    }
  } catch (error) {
    return badRequest(error.message);
  }

  if (feature === 'prefixCommands' && nextSettings.prefix !== undefined) {
    const cleaned = String(nextSettings.prefix).replace(/\s+/g, '').slice(0, 5);
    if (!cleaned) return badRequest('The command prefix cannot be empty');
    nextSettings.prefix = cleaned;
  }

  try {
    const store = await getStore();
    const result = await store.mutate(guildId, (data) => {
      if (body.enabled !== undefined) data.features[feature] = body.enabled;
      data.settings[feature] = { ...data.settings[feature], ...nextSettings };
      return {
        enabled: data.features[feature],
        settings: data.settings[feature],
      };
    }, { immediate: true });
    store.recordAudit(guildId, 'dashboard-settings', {
      feature,
      enabled: result.enabled,
      keys: Object.keys(nextSettings),
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error('[orbit] feature save failed', error);
    return serverError('Could not save the feature settings.');
  }
}
