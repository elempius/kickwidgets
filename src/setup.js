import setupCss from './setup.css';
import setupClient from './setup-client.js';
import { backgroundStyles, effects, textSpeeds, widgetArt, widgetCss, widgetScript } from './widget.js';
import liveValuesClient from './live-values-client.js';

const liveValuesScript = liveValuesClient.trimEnd();
const setupClientCode = setupClient.trimEnd().replaceAll('__TEXT_SPEEDS__', JSON.stringify(textSpeeds)).replaceAll('__BACKGROUND_STYLES__', JSON.stringify(backgroundStyles));

const palette = [['39ff14', 'Neon green'], ['00d9ff', 'Cyan'], ['9b72ff', 'Purple'], ['ff4ca0', 'Pink'], ['ffb020', 'Amber'], ['ffffff', 'White']];
function colorField(prefix, label, variable) {
  const swatches = palette.map(([value, name], i) => `<button class="swatch" type="button" data-color="${value}" style="--swatch:#${value}" aria-label="${name}" aria-pressed="${i === 0}"></button>`).join('');
  const background = prefix === 'bg-';
  return `<fieldset id="${prefix}color-field" style="--picker-color:${variable}"><legend>${label}</legend>${swatches}<input id="${prefix}color" class="color-hex" aria-label="${label} in hex format" value="${background ? '' : '#39ff14'}"${background ? ' placeholder="Same as text"' : ''} maxlength="7" pattern="#[0-9a-fA-F]{6}" spellcheck="false"><details class="color-picker"><summary><span class="color-preview" aria-hidden="true"></span>Pick color</summary><div class="color-panel"><div id="${prefix}color-square" class="color-square" aria-hidden="true"><span id="${prefix}color-marker" class="color-marker"></span></div><label>Hue<input id="${prefix}hue" class="hue" type="range" min="0" max="359" value="110"></label><label>Saturation<input id="${prefix}saturation" type="range" min="0" max="100" value="92"></label><label>Brightness<input id="${prefix}brightness" type="range" min="0" max="100" value="100"></label></div></details></fieldset>`;
}

export const setup = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KickWidgets</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
${setupCss}
${widgetCss}
</style></head><body><main><header class="page-header"><h1>KickWidgets</h1><!--account-controls--></header><p>Create an animated text widget. Add subscription values using the buttons, then copy its URL into an OBS Browser Source.</p>
<details class="import-widget"><summary>Edit an existing widget</summary><label for="existing-url">Existing OBS Browser Source URL<input id="existing-url" type="url" maxlength="2048" placeholder="https://…/overlay?…" autocomplete="off" spellcheck="false"></label><button id="load-widget" class="action" type="button">Load widget</button></details>
<input id="channel" type="hidden" value="<!--prefill-channel-->">
<div class="tabs" role="tablist" aria-label="Widget type"><button class="tab" id="tab-text" type="button" role="tab" aria-selected="true">Text</button><button class="tab" id="tab-event" type="button" role="tab" aria-selected="false">Latest event</button></div>
<div id="event-settings" hidden><label for="event">Show latest<select id="event"><option value="new">New subscriber</option><option value="renewal">Renewal</option><option value="gifts" selected>Gifted subs</option><option value="kicks">Kicks gift</option></select></label></div>
<label for="text">Widget text<textarea id="text" maxlength="120" rows="2" spellcheck="false">Subs: &lt;subs_total&gt;</textarea></label>
<div class="tokens" aria-label="Insert subscription value"><button class="action" type="button" data-token="&lt;subs_total&gt;">Active subscribers</button><button class="action" type="button" data-token="&lt;subs_today&gt;">Today</button><button class="action" type="button" data-token="&lt;subs_stream&gt;">This stream</button><button class="action" type="button" data-token="&lt;last_event&gt;">Last event</button><button class="action" type="button" data-token="&lt;last_name&gt;">Last name</button><button class="action" type="button" data-token="&lt;last_amount&gt;">Last amount</button><button class="action" type="button" data-token="&lt;last_months&gt;">Last months</button></div>
<label for="effect">Text effect<select id="effect">${effects.map(effect => `<option value="${effect}">${effect === 'wave' ? 'Soft wave' : effect.replace(/^./, c => c.toUpperCase())}</option>`).join('')}</select></label>
<label for="font">Font<select id="font"><option value="grotesk">Space Grotesk</option><option value="system">System</option><option value="serif">Serif</option><option value="mono">Monospace</option><option value="custom">Custom…</option></select></label>
<label for="custom-font" id="custom-font-row" hidden>Custom font family<input id="custom-font" maxlength="120" placeholder="Bebas Neue, sans-serif" autocomplete="off" spellcheck="false"></label>
<label for="speed"><span class="speed-heading">Text animation speed <output id="speed-value" for="speed">1×</output></span><input id="speed" type="range" min="0.5" max="2" step="0.25" value="1" aria-valuetext="Normal speed"></label>
<fieldset class="option-grid"><legend>Options</legend><label class="option"><input id="small-first" type="checkbox">Small first line</label><label class="option"><input id="bump" type="checkbox">Bump when a count increases</label></fieldset>
<details class="messages"><summary>Last event wording</summary><p class="hint">Use <code>{name}</code>, <code>{amount}</code>, and <code>{months}</code>. Leave blank for the default.</p><label for="new-msg">New subscriber<input id="new-msg" maxlength="120" placeholder="{name} subscribed" autocomplete="off" spellcheck="false"></label><label for="renewal-msg">Renewal<input id="renewal-msg" maxlength="120" placeholder="{name} resubbed for {months} months" autocomplete="off" spellcheck="false"></label><label for="gifts-msg">Gifted subs<input id="gifts-msg" maxlength="120" placeholder="{name} gifted {amount} subs" autocomplete="off" spellcheck="false"></label><label for="kicks-msg">Kicks gift<input id="kicks-msg" maxlength="120" placeholder="{name} gifted {amount} kicks" autocomplete="off" spellcheck="false"></label></details>
${colorField('', 'Text color', 'var(--accent)')}
<label for="background">Background<select id="background"><option value="none">None</option><option value="brush">Brush stroke</option><option value="panel">Angled panel</option><option value="ink">Ink splatter</option></select></label>
<div id="background-settings" class="background-settings" hidden><label class="checkbox"><input id="animate-background" type="checkbox" checked>Animate background</label>${colorField('bg-', 'Background color', 'var(--background-color,var(--accent))')}<p class="hint">Leave the hex field empty to match the text color.</p></div>
<article><h2>Preview <button id="preview-bump" class="bump-preview" type="button" aria-label="Preview bump" title="Preview bump"><svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" fill="currentColor"/></svg></button></h2><div class="stage" role="img">${widgetArt}</div><p id="preview-status" class="hint" role="status" hidden></p></article>
<label for="url">OBS Browser Source URL<input id="url" readonly></label><div class="actions"><button class="action" id="copy" type="button">Copy URL</button></div><p class="hint">Log in with Kick to use subscription values. Today means the calendar day on your OBS computer. Counts start when the channel is connected.</p>
<section id="recent-widgets" class="recent-widgets" hidden><h3>Recent widgets</h3><ul id="recent-list"></ul><button id="clear-recent" class="link" type="button">Clear recent widgets</button></section>
<section class="faq" aria-labelledby="faq-heading"><h2 id="faq-heading">Frequently asked questions</h2>
<details><summary>How do I add this to OBS?</summary><p>Choose your text, effect and color, then copy the generated URL. In OBS, add a Browser Source and paste the URL. Create another URL and source for each separate widget. Copied URLs are saved under Recent widgets in this browser.</p></details>
<details><summary>How do I connect the right channel?</summary><p>Sign in to Kick as the channel owner, then select Log in with Kick and approve access. The profile photo represents the last channel connected in this browser, not necessarily your current Kick login. Use the reconnect button beside it to connect again. If the wrong channel appears, sign out of Kick, sign in to the correct account, and connect again. Plain text widgets don't need a connection.</p></details>
<details><summary>What do the subscription values mean?</summary><p><code>&lt;subs_total&gt;</code> is active subscribers. <code>&lt;subs_today&gt;</code> counts new subscriptions, renewals and gifts today, using the OBS computer's time zone. <code>&lt;subs_stream&gt;</code> counts those received during the current stream. Counts use thousands separators.</p></details>
<details><summary>How do I show the last subscriber or gift?</summary><p>Use the <b>Latest event</b> tab and choose new subscriber, renewal, gifted subs, or Kicks gift. Its text is editable; add another widget if you want to show two event types at once. Kicks gifts are not added to subscriber counts. Existing connections must reconnect once before Kick sends Kicks gift events.</p></details>
<details><summary>Can I change the wording or language?</summary><p>Yes. Edit the templates under Last event wording using <code>{name}</code>, <code>{amount}</code> and <code>{months}</code>, or build your own text with <code>&lt;last_name&gt;</code>, <code>&lt;last_amount&gt;</code> and <code>&lt;last_months&gt;</code>. Blank wording uses the English default.</p></details>
<details><summary>Why is a value missing or different from Kick?</summary><p>The preview shows live values for a connected channel. Daily and stream counts only include events received after connecting; earlier events cannot be recovered. A dash means the value is unavailable, the channel isn't connected, or a request failed. A stale indicator means a recent value is being shown temporarily. Kick controls the active count provided by its API.</p></details>
<details><summary>Can I change the font or stack lines?</summary><p>Choose a font preset or a custom family installed on the OBS computer. Press Enter in the text field to stack lines, then enable Small first line to shrink the label. A bump animation can play when a shown count increases.</p></details>
<details><summary>Can I use more than one effect or text?</summary><p>Each URL represents one text element with one effect. Create and add separate Browser Sources for additional elements.</p></details>
</section></main><div id="toast" class="toast" role="status" aria-live="polite" aria-atomic="true" hidden><span id="toast-message"></span><button id="toast-dismiss" type="button" aria-label="Dismiss notification">×</button></div>
<script>${widgetScript}${liveValuesScript}
${setupClientCode}
</script></body></html>`;

export function lastChannel(request) {
  const prefix = '__Host-kick-last-channel=';
  const value = request.headers.get('Cookie')?.split(';').map(part => part.trim()).find(part => part.startsWith(prefix))?.slice(prefix.length);
  return /^[a-z0-9_-]{1,25}$/i.test(value || '') ? value.toLowerCase() : null;
}

export function setupPage(channel) {
  const account = channel
    ? `<div class="account-controls"><span class="account-avatar" role="img" title="Last connected: ${channel}" aria-label="Last connected channel: ${channel}"><span id="account-initial" aria-hidden="true">${channel[0].toUpperCase()}</span><img id="account-photo" data-connected="1" alt="" referrerpolicy="no-referrer" hidden></span><a id="connect" class="reconnect" href="/auth/connect" aria-label="Reconnect Kick channel" title="Reconnect Kick channel"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14-5L4 8m0-4v4h4M4 13a8 8 0 0 0 14 5l2-2m0 4v-4h-4"/></svg></a></div>`
    : '<div class="account-controls"><a id="connect" class="action login" href="/auth/connect">Log in with Kick</a></div>';
  return setup.replace('<!--account-controls-->', account).replace('<!--prefill-channel-->', channel || '');
}
