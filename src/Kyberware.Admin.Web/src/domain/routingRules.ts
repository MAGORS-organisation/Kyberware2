import type { MessageKey } from '../i18n/en';
import type { Params } from '../i18n';
import { CHANNELS, PLATFORMS, type RoutingRule, type RuleAction, type RuleCondition, type VersionPredicate } from '../api/types';

/**
 * Client-side mirror of src/Kyberware.Domain/Routing/RoutingRuleValidator.cs. It exists so the editor
 * can refuse to submit a rule set the control plane would refuse anyway, and say why next to the
 * offending field. The server remains the authority; its problem document is still rendered when
 * it disagrees.
 *
 * Paths use the validator's spelling (`rules[2].then.url`); the control plane reports the same
 * paths prefixed with `routing_` (`routing_rules[2].then.url`), and RuleBuilder strips that prefix
 * to match a server-reported error to the same field.
 */
export const MAX_RULES = 50;

/** The subdivision part of an ISO 3166-2 code, as the GeoIP database reports it: BL for SK-BL. */
const REGION_CODE = /^[A-Za-z0-9]{1,3}$/;

/** A two- or three-letter primary subtag, then optional subtags separated by '-' or '_'. */
const LANGUAGE_TAG = /^[A-Za-z]{2,3}([-_][A-Za-z0-9]{1,8})*$/;

const VERSION_BOUNDS = ['eq', 'gt', 'gte', 'lt', 'lte'] as const;

export interface RuleProblem {
  path: string;
  key: MessageKey;
  params?: Params;
}

export function isDefaultRule(rule: RoutingRule): boolean {
  return rule.when === null || rule.when === undefined;
}

function rulePath(index: number, suffix = ''): string {
  return `rules[${index}]${suffix}`;
}

function validateUrl(url: string | null | undefined, path: string, errors: RuleProblem[]): void {
  if (!url || !url.trim()) {
    return;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    errors.push({ path, key: 'rules.err.urlNotAbsolute' });
    return;
  }
  const scheme = parsed.protocol.replace(/:$/, '');
  if (scheme !== 'http' && scheme !== 'https') {
    errors.push({ path, key: 'rules.err.urlScheme', params: { scheme } });
  }
}

function validateAction(action: RuleAction | undefined, index: number, errors: RuleProblem[]): void {
  if (!action) {
    errors.push({ path: rulePath(index, '.then'), key: 'rules.err.webNeedsUrl' });
    return;
  }

  if (action.action === 'web' && !action.url?.trim()) {
    errors.push({ path: rulePath(index, '.then.url'), key: 'rules.err.webNeedsUrl' });
  }

  if ((action.action === 'app_or_store' || action.action === 'store_only') && !action.store_url?.trim()) {
    errors.push({ path: rulePath(index, '.then.store_url'), key: 'rules.err.storeNeedsUrl' });
  }

  validateUrl(action.url, rulePath(index, '.then.url'), errors);
  validateUrl(action.store_url, rulePath(index, '.then.store_url'), errors);

  const deeplink = action.deeplink_path;
  if (deeplink && (deeplink.includes('://') || deeplink.startsWith('//') || deeplink.startsWith('\\\\'))) {
    errors.push({ path: rulePath(index, '.then.deeplink_path'), key: 'rules.err.deeplinkAbsolute' });
  }
}

function validateCondition(when: RuleCondition, index: number, errors: RuleProblem[]): void {
  const ab = when.ab;
  if (ab && ab.length > 0) {
    const seen = new Set<string>();
    let total = 0;
    ab.forEach((variant, v) => {
      const name = variant.variant?.trim() ?? '';
      if (!name) {
        errors.push({ path: rulePath(index, `.when.ab[${v}].variant`), key: 'rules.err.abVariantRequired' });
      } else if (seen.has(name.toLowerCase())) {
        errors.push({
          path: rulePath(index, `.when.ab[${v}].variant`),
          key: 'rules.err.abVariantDuplicate',
          params: { name },
        });
      } else {
        seen.add(name.toLowerCase());
      }

      if (!Number.isInteger(variant.percent) || variant.percent < 1 || variant.percent > 100) {
        errors.push({ path: rulePath(index, `.when.ab[${v}].percent`), key: 'rules.err.abPercentRange' });
      } else {
        total += variant.percent;
      }
    });
    if (total > 100) {
      errors.push({ path: rulePath(index, '.when.ab'), key: 'rules.err.abSum', params: { total } });
    }
  }

  const window = when.time_window;
  if (window) {
    if (window.from && window.to) {
      const from = Date.parse(window.from);
      const to = Date.parse(window.to);
      if (!Number.isNaN(from) && !Number.isNaN(to) && to <= from) {
        errors.push({ path: rulePath(index, '.when.time_window.to'), key: 'rules.err.windowOrder' });
      }
    }
    window.hours_utc?.forEach((hour, h) => {
      if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
        errors.push({ path: rulePath(index, `.when.time_window.hours_utc[${h}]`), key: 'rules.err.hourRange' });
      }
    });
    window.days_of_week_utc?.forEach((day, d) => {
      if (!Number.isInteger(day) || day < 0 || day > 6) {
        errors.push({ path: rulePath(index, `.when.time_window.days_of_week_utc[${d}]`), key: 'rules.err.dayRange' });
      }
    });
  }

  when.country?.forEach((code, c) => {
    if (!/^[A-Za-z]{2}$/.test(code)) {
      errors.push({ path: rulePath(index, `.when.country[${c}]`), key: 'rules.err.countryCode', params: { code } });
    }
  });

  // The rest mirrors the vocabulary check in RoutingRuleValidator.ValidateCondition: a value the
  // routing engine cannot compare never matches, and a condition that constrains nothing matches
  // everyone and hides every rule after it. Blank entries are skipped: normalizeRules drops them.
  if (Object.keys(normalizeCondition(when)).length === 0) {
    errors.push({ path: rulePath(index, '.when'), key: 'rules.err.emptyCondition' });
  }

  checkValues(when.platform, index, '.when.platform', (v) => (PLATFORMS as readonly string[]).includes(v.toLowerCase()), 'rules.err.platformUnknown', errors);
  checkValues(when.channel, index, '.when.channel', (v) => (CHANNELS as readonly string[]).includes(v.toLowerCase()), 'rules.err.channelUnknown', errors);
  checkValues(when.region, index, '.when.region', (v) => REGION_CODE.test(v), 'rules.err.regionCode', errors);
  checkValues(when.language, index, '.when.language', (v) => LANGUAGE_TAG.test(v), 'rules.err.languageTag', errors);
  validateVersion(when.os_version, index, '.when.os_version', errors);
  validateVersion(when.app_version, index, '.when.app_version', errors);
}

function checkValues(
  values: readonly string[] | null | undefined,
  index: number,
  field: string,
  accepts: (value: string) => boolean,
  key: MessageKey,
  errors: RuleProblem[],
): void {
  values?.forEach((raw, v) => {
    // A link stored before this check can still carry a null entry; it is dropped on save.
    const value = typeof raw === 'string' ? raw.trim() : '';
    if (value && !accepts(value)) {
      errors.push({ path: rulePath(index, `${field}[${v}]`), key, params: { value } });
    }
  });
}

/** The numeric part of a version: the server ignores a -pre or +build suffix, so this does too. */
function versionCore(value: string): string {
  return (value.trim().split(/[-+]/, 1)[0] ?? '').trim();
}

/** Mirrors VersionComparer.IsWellFormed: one or more dot-separated numbers, at most 128 characters. */
function isWellFormedVersion(value: string): boolean {
  const core = versionCore(value);
  return value.length <= 128 && core !== '' && core.split('.').every((c) => /^[0-9]+$/.test(c));
}

/** Mirrors VersionComparer.Compare for well-formed versions: numeric, missing components are zero. */
function compareVersions(left: string, right: string): number {
  const a = versionCore(left).split('.').map(Number);
  const b = versionCore(right).split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference !== 0) {
      return difference < 0 ? -1 : 1;
    }
  }
  return 0;
}

/** Whether any version satisfies every bound, exactly as RoutingRuleValidator.IsSatisfiable decides it. */
function isSatisfiable(p: VersionPredicate): boolean {
  if (p.eq) {
    const eq = p.eq;
    return (
      (!p.gt || compareVersions(eq, p.gt) > 0) &&
      (!p.gte || compareVersions(eq, p.gte) >= 0) &&
      (!p.lt || compareVersions(eq, p.lt) < 0) &&
      (!p.lte || compareVersions(eq, p.lte) <= 0)
    );
  }
  let lower = p.gte || undefined;
  let lowerInclusive = true;
  if (p.gt && (!lower || compareVersions(p.gt, lower) >= 0)) {
    lower = p.gt;
    lowerInclusive = false;
  }
  let upper = p.lte || undefined;
  let upperInclusive = true;
  if (p.lt && (!upper || compareVersions(p.lt, upper) <= 0)) {
    upper = p.lt;
    upperInclusive = false;
  }
  if (!lower || !upper) {
    return true;
  }
  const order = compareVersions(lower, upper);
  return order < 0 || (order === 0 && lowerInclusive && upperInclusive);
}

function validateVersion(predicate: VersionPredicate | null | undefined, index: number, field: string, errors: RuleProblem[]): void {
  // Judged as it is sent: normalizeRules trims every bound and drops the blank ones.
  const cleaned = cleanVersion(predicate);
  if (!cleaned) {
    return;
  }
  let wellFormed = true;
  for (const bound of VERSION_BOUNDS) {
    const value = cleaned[bound];
    if (value && !isWellFormedVersion(value)) {
      errors.push({ path: rulePath(index, `${field}.${bound}`), key: 'rules.err.versionFormat', params: { value } });
      wellFormed = false;
    }
  }
  if (wellFormed && !isSatisfiable(cleaned)) {
    errors.push({ path: rulePath(index, field), key: 'rules.err.versionRange' });
  }
}

/** Returns every problem, never just the first, exactly like the server. */
export function validateRules(rules: readonly RoutingRule[] | null | undefined): RuleProblem[] {
  const errors: RuleProblem[] = [];

  if (!rules || rules.length === 0) {
    errors.push({ path: 'rules', key: 'rules.err.empty' });
    return errors;
  }

  if (rules.length > MAX_RULES) {
    errors.push({ path: 'rules', key: 'rules.err.tooMany', params: { max: MAX_RULES, count: rules.length } });
  }

  const seenIds = new Set<string>();
  let defaults = 0;

  rules.forEach((rule, index) => {
    const id = rule.id?.trim() ?? '';
    if (!id) {
      errors.push({ path: rulePath(index, '.id'), key: 'rules.err.idRequired' });
    } else if (seenIds.has(id)) {
      errors.push({ path: rulePath(index, '.id'), key: 'rules.err.idDuplicate', params: { id } });
    } else {
      seenIds.add(id);
    }

    if (isDefaultRule(rule)) {
      defaults += 1;
      if (index !== rules.length - 1) {
        errors.push({ path: rulePath(index), key: 'rules.err.defaultNotLast' });
      }
    } else {
      validateCondition(rule.when as RuleCondition, index, errors);
    }

    validateAction(rule.then, index, errors);
  });

  if (defaults === 0) {
    errors.push({ path: 'rules', key: 'rules.err.noDefault' });
  } else if (defaults > 1) {
    errors.push({ path: 'rules', key: 'rules.err.multipleDefaults', params: { count: defaults } });
  }

  return errors;
}

export function hasDefaultRule(rules: readonly RoutingRule[]): boolean {
  return rules.some(isDefaultRule);
}

let counter = 0;

export function newRuleId(prefix = 'rule'): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}${counter.toString(36)}`;
}

export function emptyRule(): RoutingRule {
  return {
    id: newRuleId(),
    when: {},
    then: { action: 'web', interstitial: 'auto' },
  };
}

export function defaultRule(targetUrl?: string): RoutingRule {
  return {
    id: 'default',
    when: null,
    then: { action: 'web', url: targetUrl && targetUrl.trim() ? targetUrl : undefined, interstitial: 'auto' },
  };
}

function cleanArray<T>(values: T[] | null | undefined): T[] | undefined {
  if (!values) {
    return undefined;
  }
  const cleaned = values.filter((v) => v !== null && v !== undefined && String(v).trim() !== '');
  return cleaned.length > 0 ? cleaned : undefined;
}

function cleanString(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function cleanObject<T extends object>(value: T | null | undefined): T | undefined {
  if (!value) {
    return undefined;
  }
  const entries = Object.entries(value).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return entries.length > 0 ? (Object.fromEntries(entries) as T) : undefined;
}

/** Trims and lowercases each entry and drops blank ones and duplicates: the schema's enums are lowercase and unique. */
function cleanLowercase<T extends string>(values: T[] | null | undefined): T[] | undefined {
  const cleaned = cleanArray(values)?.map((v) => v.trim().toLowerCase() as T);
  return cleaned ? [...new Set(cleaned)] : undefined;
}

/** Trims every version bound and drops the blank ones; a predicate with no bound left is dropped. */
function cleanVersion(value: VersionPredicate | null | undefined): VersionPredicate | undefined {
  if (!value) {
    return undefined;
  }
  const cleaned: VersionPredicate = {};
  for (const bound of VERSION_BOUNDS) {
    const trimmed = cleanString(value[bound]);
    if (trimmed) {
      cleaned[bound] = trimmed;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

/**
 * Spells a stored condition's platforms and channels the way the editor's boxes do. The server and
 * the edge compare them case-insensitively and trimmed, so a rule written through the API can hold
 * "IOS" or " browser "; mapped to the known lowercase value it ticks the real box instead of adding
 * an unknown one. A value that is still unknown is kept as it is, so it shows as its own ticked box
 * and can be unticked. Blank and null entries are dropped, and so are duplicates.
 */
export function canonicalCondition(when: RuleCondition): RuleCondition {
  const canonical: RuleCondition = { ...when };
  if (when.platform) canonical.platform = canonicalValues(when.platform, PLATFORMS);
  if (when.channel) canonical.channel = canonicalValues(when.channel, CHANNELS);
  return canonical;
}

function canonicalValues<T extends string>(values: readonly (T | null | undefined)[], known: readonly T[]): T[] {
  const canonical: T[] = [];
  for (const value of values) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const lower = value.trim().toLowerCase();
    const spelled = known.find((k) => k === lower) ?? value;
    if (!canonical.includes(spelled)) canonical.push(spelled);
  }
  return canonical;
}

/** Strips the empty members of one condition, exactly as normalizeRules sends it. */
function normalizeCondition(when: RuleCondition): RuleCondition {
  const cleanedWhen: RuleCondition = {};
  const platform = cleanLowercase(when.platform);
  if (platform) cleanedWhen.platform = platform;
  const country = cleanArray(when.country)?.map((c) => c.trim().toUpperCase());
  if (country) cleanedWhen.country = country;
  const region = cleanArray(when.region)?.map((r) => r.trim());
  if (region) cleanedWhen.region = region;
  const language = cleanArray(when.language)?.map((l) => l.trim().toLowerCase());
  if (language) cleanedWhen.language = language;
  const channel = cleanLowercase(when.channel);
  if (channel) cleanedWhen.channel = channel;
  const osVersion = cleanVersion(when.os_version);
  if (osVersion) cleanedWhen.os_version = osVersion;
  const appVersion = cleanVersion(when.app_version);
  if (appVersion) cleanedWhen.app_version = appVersion;
  if (when.time_window) {
    const tw = cleanObject({
      from: cleanString(when.time_window.from),
      to: cleanString(when.time_window.to),
      hours_utc: cleanArray(when.time_window.hours_utc),
      days_of_week_utc: cleanArray(when.time_window.days_of_week_utc),
    });
    if (tw) cleanedWhen.time_window = tw;
  }
  const ab = when.ab?.filter((v) => v.variant.trim() || v.percent);
  if (ab && ab.length > 0) {
    cleanedWhen.ab = ab.map((v) => ({ variant: v.variant.trim(), percent: v.percent }));
  }
  return cleanedWhen;
}

/**
 * Strips empty members so the document the server receives matches the schema in
 * tests/Kyberware.ContractTests/Contracts/routing-rules.schema.json (which forbids additional and
 * empty properties). A condition with nothing left becomes... still a condition: the canonical
 * default rule is `when` absent, and the editor decides that explicitly, never by accident. The
 * server refuses such an empty condition, and validateRules says so before it is sent.
 */
export function normalizeRules(rules: readonly RoutingRule[]): RoutingRule[] {
  return rules.map((rule) => {
    const then: RuleAction = {
      action: rule.then.action,
      url: cleanString(rule.then.url),
      deeplink_path: cleanString(rule.then.deeplink_path),
      store_url: cleanString(rule.then.store_url),
      referrer_template: cleanString(rule.then.referrer_template),
      interstitial: rule.then.interstitial ?? 'auto',
    };
    const cleanedThen = Object.fromEntries(
      Object.entries(then).filter(([, v]) => v !== undefined),
    ) as RuleAction;

    if (isDefaultRule(rule)) {
      return { id: rule.id.trim(), then: cleanedThen };
    }

    return { id: rule.id.trim(), when: normalizeCondition(rule.when as RuleCondition), then: cleanedThen };
  });
}

/** Builds the two platform fallback rules, in front of the existing default rule. */
export function platformFallbackRules(iosStoreUrl: string, androidStoreUrl: string, deeplinkPath?: string): RoutingRule[] {
  const rules: RoutingRule[] = [];
  if (iosStoreUrl.trim()) {
    rules.push({
      id: 'ios',
      when: { platform: ['ios'] },
      then: { action: 'app_or_store', store_url: iosStoreUrl.trim(), deeplink_path: deeplinkPath || undefined, interstitial: 'auto' },
    });
  }
  if (androidStoreUrl.trim()) {
    rules.push({
      id: 'android',
      when: { platform: ['android'] },
      then: {
        action: 'app_or_store',
        store_url: androidStoreUrl.trim(),
        deeplink_path: deeplinkPath || undefined,
        referrer_template: 'dl_cid={click_id}&utm_source={utm_source}&utm_campaign={utm_campaign}',
        interstitial: 'auto',
      },
    });
  }
  return rules;
}
