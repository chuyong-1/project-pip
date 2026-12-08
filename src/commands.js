// Everything you type goes through here: your own commands first (by code), then the fast path (quick lookups by
// code), then Pip (Claude Haiku with tasks and actions) or plain Claude Haiku chat.
// What Pip can do with WhatsApp is in src/actions.js; how your answers to its questions are read is in src/answers.js;
// each feature reads its own messages (src/apps.js, src/deadlines.js, src/reminders.js, src/picks.js…).
import Anthropic from "@anthropic-ai/sdk";
import * as store from "./store.js";
import * as index from "./messages.js";
import * as usage from "./usage.js";
import { handleMessage, startFreshChat, chatWithHaiku, AUTO_SMART_PER_DAY, thinkHarder } from "./brain.js";
import { findClaude, warmCount } from "./claude-cli.js";
import { deleteSessionTexts } from "./whatsapp-guard.js";
import { ctx, myIds, core, useApi, status, changed, log, health, FRESH_CHAT, enqueue, track, untrack, working, commandReply } from "./ctx.js";
import { tellMe, selfTest } from "./wa.js";
import { listJobs, stopJob, runLaptop, sendLaptopFileToMe, laptopAction, continueJob, projectAction, devAction, continueDev, shipDev, dropDev, fixMistakes, teamCommand, lineCommand } from "./laptop-control.js";
import { describeProjects, findProject } from "./projects.js";
import { addTrace, lastTrace, describeTrace, parseFeedback, addFeedback, likelyMistake, listFeedback, describeMistakes } from "./learning.js";
import { describeAnswers, forgetAnswer } from "./decisions.js";
import { mailCheck } from "./mail-bridge.js";
import { calCommand } from "./calendar.js";
import { parseFast } from "./fastpath.js";
import { answerReminder, isReminderReply } from "./reminders.js";
import { deadlinesMessage } from "./deadlines.js";
import { isStudyRequest } from "./study.js";
import { appsMessage } from "./apps.js";
import { quietCommand } from "./followups.js";
import { splitTopic, switchTopic, switchedText, topicLabel, currentTopic, topicsCommand, MAIN } from "./topics.js";
import { splitBot, botTopic, botOfTopic, allBots, switchedToBot, botsCommand, councilCommand } from "./bots.js";
import { clearCommand, cleanCommand } from "./clear.js";
import { describeDev } from "./dev.js";
import { askWhichUpdate, updateOn, answerUpdatePick, updateOptions } from "./activity.js";
import { typoReply } from "./command-list.js";
import { watchCommand } from "./watch.js";
import { webCommand } from "./web.js";
import { limitReply, __setLimitDeps } from "./chat-limit.js";
import { seeScreen } from "./see.js";
import { dailyCommand } from "./daily.js";
import { screenshotTip } from "./review.js";
import { isWatching } from "./watch.js";
import { screenshot as takeScreenshot } from "./laptop.js";
import { knowCommand } from "./graph.js";
import { archive, correctLast, recallCommand } from "./recall.js";
import { choose, picksCommand } from "./picks.js";
import { actions, sendDraftNow, chatsNamedIn, replyContext } from "./actions.js";
import { answerPick, answerWaiting, draftCommand, sameFolder } from "./answers.js";
import { forDisplay, forAi } from "./private.js";
import { changedSettings } from "./settings.js";
import { startMatrix, lastReport } from "./matrix/launch.js";
import { crewCommand } from "./crew.js";
import { codexPlanText } from "./engines/codex-usage.js";
import { learnedLines } from "./router.js";

// Kept here too, for the code and tests that import them from this file.
export { privateBlock, forDisplay, forAi } from "./private.js";
export { actions, sendDraftNow, replyContext, wantsReply, EVERYONE } from "./actions.js";

// The newest job (last 30 minutes) whose answer says it needed a browser it didn't have. null otherwise.
export const NEEDS_BROWSER = /no internet|internet access|couldn[’']?t (?:reach|open|access|load)|can[’']?t (?:reach|open|access)|offline|no network|network access|no browser|browser|chrome|web ?page|website/i;
export function needsBrowser(now = Date.now()) {
  const last = store.recentJobs().at(-1);
  if (!last?.task || !last.at || now - (store.parseLocal(last.at)?.getTime() || 0) > 30 * 60_000) return null;
  return NEEDS_BROWSER.test(String(last.result || "")) ? last : null;
}

// ---- the brain ----

export async function think(text, source, { forwarded = false, confirmSend, retry = null, voice = false } = {}) {
  log(`> [${source}${forwarded ? ", forwarded" : ""}] ${text}`);
  const topic = currentTopic(); // the answer goes into this topic's conversation, even if you switch meanwhile
  status.thinking = true;
  core.emit("thinking", true);
  changed();
  let reply;
  let lanes = null;
  let answered = false;
  const t0 = Date.now();
  handleMessage.lastTrace = null;
  try {
    // Your send requests: the terminal asks y/n right away; WhatsApp asks you to reply "yes".
    // now: your own words asked to send (src/danger.js wantsSendNow, decided by code in applyPlan): no question.
    const requestSend = async (id, { now: sendNow = false } = {}) => {
      const d = store.getDraft(id);
      if (!d || d.status !== "pending") return `⚠️ Draft #${id} isn't waiting to be sent.`;
      if (sendNow && !forwarded && !voice) return (await sendDraftNow(id, { shown: d.text })).text;
      if (confirmSend) {
        status.thinking = false;
        core.emit("thinking", false);
        return (await confirmSend(d)) ? (await sendDraftNow(id, { shown: d.text })).text : `Okay, draft #${id} was not sent.`;
      }
      const prompt = `📤 Send draft #${id} to *${d.toName}*?\n“${d.text}”\nReply *yes* to send it, or *no*.`;
      // Each draft gets its own yes: a second one in the same answer waits its turn instead of replacing the first.
      const now = store.askPending({ question: `Send draft #${id} to ${d.toName}? (waiting for yes/no)`, type: "confirm_send", draftId: id, text: d.text, prompt });
      return now ? prompt : `📝 Draft #${id} to *${d.toName}* is ready too. I'll ask about it after you answer the question above.`;
    };
    const laptopJob = (action, target, models = {}) => laptopAction(action, target, { confirmSend, ...models, said: forwarded ? null : text });
    // Only for your own typed request to reply to someone — never for forwarded content.
    const replyTo = forwarded ? null : await replyContext(text).catch((e) => (log("Couldn't read the chat to reply to:", e?.message || e), null));
    // Which skills the message needs is decided in code (src/skills.js); naming a WhatsApp chat brings in WhatsApp.
    const words = new Set(index.tokenize(text));
    const chatNamed = chatsNamedIn(text).some((c) => index.tokenize(c.name).some((t) => t.length > 2 && words.has(t)));
    const projectJob = (p) => projectAction(p, { confirmSend, said: forwarded ? null : text });
    reply = await handleMessage(text, { ...actions, requestSend, laptop: laptopJob, project: projectJob }, { forwarded, replyTo, hints: { chatNamed, retry: forwarded ? null : retry, voice } });
    lanes = handleMessage.lastLanes || null;
    answered = true;
    if (replyTo) reply += `\n\n_👀 I read ${replyTo.name}'s last ${replyTo.count} messages to write this._`;
  } catch (err) {
    log(err?.stack || err);
    if (err instanceof Anthropic.AuthenticationError) reply = "My Claude API key isn't working. Check the .env file.";
    else if (err instanceof Anthropic.RateLimitError) reply = "I'm being rate limited. Try again in a minute.";
    else if (err instanceof Anthropic.APIError) reply = `Claude had a problem (${err.status}). Try again shortly.`;
    else if (/not logged in|login|auth/i.test(String(err.message))) reply = "Claude Code isn't signed in. Run: claude auth login";
    else if (/limit/i.test(String(err.message))) reply = limitReply(err.message, forwarded ? null : text); // when it's back + what still works (src/chat-limit.js)
    else if (/didn't answer within/i.test(String(err.message))) reply = "Claude took too long to answer (I tried twice). Try again in a moment.";
    else reply = "Something went wrong on my side (I tried twice). Try again shortly — /doctor shows what's up.";
  } finally {
    status.thinking = false;
    core.emit("thinking", false);
  }
  // You see everything; Claude's copy of the conversation leaves out other people's messages.
  store.rememberExchange(forwarded ? `[forwarded] ${text}` : text, forDisplay(reply), source, "pip", forAi(reply), lanes, topic);
  // Kept for later recall (src/recall.js): your words and Claude's copy of the answer. Never forwarded content, and
  // not an answer that failed before Claude replied.
  if (answered && !forwarded) archive({ you: text, answer: forAi(reply), lanes: lanes || [] });
  // A note of how this answer was made (/why, and for mistakes you flag). Redacted answer only.
  // The exchange just before is kept too (redacted), so a flagged mistake can be replayed with its context.
  const prev = store.recentHistory(2).length === 2 ? store.recentHistory(2)[0] : null;
  const before = prev && prev.who === "pip" ? { you: String(prev.you).slice(0, 300), answer: String(prev.forAi ?? prev.assistant ?? "").slice(0, 300), lanes: prev.lanes || null } : null;
  addTrace({ via: "claude", source, you: forwarded ? `[forwarded] ${text}` : text, ...(handleMessage.lastTrace || { did: ["something went wrong before an answer"] }), before, answer: forAi(reply), ms: Date.now() - t0 });
  reply = forDisplay(reply);
  log(`< ${reply}`);
  changed();
  return reply;
}

// Plain Claude Haiku chat: general questions, no tools, can't change anything.
export async function haiku(text, source) {
  log(`> [${source}, haiku] ${text}`);
  const topic = currentTopic();
  status.thinking = true;
  core.emit("thinking", true);
  changed();
  let reply;
  try {
    reply = await chatWithHaiku(text, { source });
  } catch (err) {
    log(err?.stack || err);
    reply = /limit/i.test(String(err?.message)) ? limitReply(err.message, text) : "Claude Haiku couldn't answer right now. Try again shortly.";
  } finally {
    status.thinking = false;
    core.emit("thinking", false);
  }
  store.rememberExchange(text, reply, source, "haiku", null, ["haiku"], topic); // plain chat is its own area
  addTrace({ via: "haiku", source, you: text, did: ["answered as plain Claude Haiku"], answer: reply });
  log(`< [haiku] ${reply.slice(0, 200)}`);
  changed();
  return reply;
}

export function chatMode() {
  return store.loadState().chatMode === "haiku" ? "haiku" : "pip";
}

export function setChatMode(mode) {
  const state = store.loadState();
  state.chatMode = mode;
  store.saveState(state);
  status.chatMode = mode;
  changed();
}


export async function usageCheck() {
  const alert = usage.checkAlert();
  if (!alert) return;
  store.addNotice("usage", alert);
  core.emit("usage", alert);
  await tellMe(alert);
}


// Topics (src/topics.js): "#study …" switches to that topic first, then the rest is answered there; "#study" alone just
// switches. Replies in a topic other than main say which one, so you always know where you are.
export async function route(text, source, opts = {}) {
  // "@coder why is this slow": one of your named bots (src/bots.js). A bot is a conversation of its own, like a
  // topic, plus its own voice; "@pip" goes back to the main conversation.
  const bot = splitBot(text);
  if (bot) {
    const r = switchTopic(bot.bot === "pip" ? MAIN : botTopic(bot.bot));
    changed();
    if (!r.ok || !bot.rest) return commandReply(text, switchedToBot(bot.bot, r), source);
    text = bot.rest;
  }
  const { topic, rest } = bot ? { topic: null, rest: text } : splitTopic(text);
  if (topic) {
    const r = switchTopic(topic);
    changed();
    if (!r.ok || !rest) return commandReply(text, switchedText(r), source);
    text = rest;
  }
  const reply = await routeMessage(text, source, opts);
  const label = topicLabel();
  const speaking = botOfTopic(currentTopic());
  if (speaking && typeof reply === "string") return `${allBots()[speaking].icon} _@${speaking}_\n${reply}`;
  return label && typeof reply === "string" ? `🏷️ _${label}_\n${reply}` : reply;
}

// quick: this message skipped the line (skipsQueue). If it turns out to need Claude after all, it joins the line then,
// so two Claude answers never run at once.
async function routeMessage(text, source, { confirmSend, item, quick = false, voice = false } = {}) {
  const lower = text.trim().toLowerCase();
  let retryWhy = null;
  try {
    const prev = lastTrace();
    const why = likelyMistake(text, prev, { pending: store.getPending() });
    if (why === "you corrected it") correctLast(text); // kept with the exchange it corrects (src/recall.js)
    retryWhy = why; // a correction or a retry after a failed answer: this one gets Sonnet (auto think-harder, src/brain.js)
    if (why && addFeedback(prev, `(noticed: ${why}) you then said: “${text.trim().slice(0, 200)}”`, { auto: true })) log(`Noted a likely mistake: "${prev.you}" (${why}).`);
  } catch (e) {
    log("Couldn't note a likely mistake:", e?.message || e);
  }
  let m;
  if ((m = lower.match(/^\/(?:smart|think)\s+auto\s+(on|off)[\s.!]*$/))) {
    const st = store.loadState();
    st.autoSmartOff = m[1] === "off";
    store.saveState(st);
    return commandReply(text, m[1] === "off" ? "🧠 Okay: Sonnet only when you ask (*/smart …* or \"think harder\")." : `🧠 Back on: Sonnet answers by itself when you correct me, for decisions and plans, and for long messages (at most ${AUTO_SMART_PER_DAY} a day).`, source);
  }
  if ((m = text.trim().match(/^\/(?:ask|haiku)\s+([\s\S]+)/i))) {
    working(item);
    return haiku(m[1], source);
  }
  if (lower === "/haiku") {
    setChatMode("haiku");
    return commandReply(text, "💬 Now chatting with *Claude Haiku* — ask me anything. Type */pip* to go back to your task assistant.", source);
  }
  if (lower === "/pip") {
    setChatMode("pip");
    return commandReply(text, "🐱 Back to Pip, your task assistant.", source);
  }
  working(item);
  const cmd = await command(text, { confirmSend, voice });
  if (cmd !== null) {
    // /why and 👎 talk about the previous answer, so they don't replace its note.
    if (!/^\/why\b/i.test(lower) && !parseFeedback(text)) addTrace({ via: "command", source, you: text, did: [`ran ${text.trim().split(/\s+/)[0]}`], answer: forAi(cmd) });
    return commandReply(text, forDisplay(cmd), source);
  }
  if (chatMode() !== "haiku") {
    const t0 = Date.now();
    const fast = await fastPath(text, source, confirmSend).catch((e) => (log("Fast path failed, asking Claude:", e?.message || e), null));
    if (fast !== null) {
      addTrace({ via: "instant", source, you: text, did: [`instant ${parseFast(text)?.kind || "answer"}`], answer: forAi(fast), ms: Date.now() - t0 });
      return fast;
    }
  }
  const slow = async () => {
    const reply = chatMode() === "haiku" ? await haiku(text, source) : await think(text, source, { confirmSend, retry: retryWhy, voice });
    await usageCheck();
    return reply;
  };
  if (!quick) return slow();
  const waiting = track(text, source);
  return enqueue(() => (working(waiting), slow())).finally(() => untrack(waiting));
}

// ---- fast path: common requests answered by code in milliseconds, no AI (see src/fastpath.js) ----
// Only for your own typed messages (route is never used for forwarded content), and never while Pip is waiting for
// your yes/no (that answer must stay in order). A "which one?" question waiting doesn't slow quick lookups down: it
// stays waiting for your answer. Anything unclear returns null and goes to Claude as usual.
export async function fastPath(text, source, confirmSend) {
  if (store.isConfirm(store.getPending())) return null;
  const f = parseFast(text);
  if (!f) return null;
  let reply = null;
  let lanes = [];
  if (f.kind === "open_vscode") {
    // "Open the folder os on vs code" (real miss: 29 s of planning). Only when the name clearly matches a project;
    // anything else goes to Claude as usual. The open itself still needs your yes, like any app (projectAction).
    const { best, sure } = findProject(f.query);
    if (!best || (!sure && f.query)) return null;
    reply = await projectAction({ action: "open", query: f.query }, { confirmSend });
    lanes = ["projects", "laptop"];
  }
  if (f.kind === "read_chat") {
    let name = f.name;
    if (!name) {
      const last = store.loadState().lastChat;
      if (!last || Date.now() - last.at > 12 * 3600 * 1000) return null;
      if (f.again && !(store.loadState().lastLanes || []).includes("whatsapp")) return null; // "check again" about something else
      name = last.name;
    } else if (!index.findChats(name).some((c) => !myIds.has(c.id))) return null; // not a chat name: let Claude work it out
    reply = await actions.readChat(name, 12);
    lanes = ["whatsapp"];
  } else if (f.kind === "who_most") {
    // Counts from Pip's own copy of your chats (src/messages.js), never message text; your self-chat isn't counted.
    reply = index.whoTalksMost({ days: f.days, mine: f.mine, skip: myIds });
    lanes = ["whatsapp"];
  } else if (f.kind === "whats_new") {
    reply = await actions.whatsNew();
    lanes = ["whatsapp"];
  } else if (f.kind === "see_screen") {
    // One screenshot Claude looks at (no tools), only because you asked; it goes to your chat too (src/see.js).
    reply = await seeScreen(f.question, { screenshot: takeScreenshot, send: (file) => sendLaptopFileToMe(file, "Screenshot (what I looked at)", false) });
    lanes = ["laptop"];
  } else if (f.kind === "jobs") {
    // What's going on (src/activity.js): jobs, self-fixes, /watch, drafts and questions waiting for you, what ended lately.
    // Nothing going on: "what's the status" may mean something else, so Claude works it out.
    // "update?": the details when one thing is going on, else "update on which one?" (src/activity.js).
    // Nothing going on, but you just opened or talked about a project: "what is the status" means that project, so
    // Claude answers with it (real miss, 2026-11-13: right after "open os in VS Code" it listed jobs from hours ago).
    const mentionsJob = /\bjobs?\b/i.test(text);
    const cur = store.loadState().lastProject;
    if (!mentionsJob && cur && Date.now() - cur.at < 30 * 60_000 && !updateOptions().some((o) => o.active)) return null;
    reply = askWhichUpdate(undefined, { kind: mentionsJob ? "job" : null });
    if (reply === null) return null;
    lanes = ["laptop"];
  } else if (f.kind === "update_on") {
    reply = updateOn(f.want);
    if (reply === null) return null;
    lanes = ["laptop"];
  } else if (f.kind === "laptop") {
    reply = await runLaptop(f.action); // screenshot / status / lock: safe actions, no yes needed
    // Lots of screenshots by hand: a one-time tip about /watch (src/review.js). Not for /daily's own runs.
    if (f.action === "screenshot" && source !== "daily") {
      const tip = screenshotTip(Date.now(), { watching: isWatching() });
      if (tip) reply += `
${tip}`;
    }
    lanes = ["laptop"];
  } else if (f.kind === "mail") {
    reply = await mailCheck();
    lanes = ["gmail"];
  } else if (f.kind === "reminder") {
    const at = store.formatLocal(f.at);
    const [t] = store.addTasks([{ title: f.title, due: at, remind_at: at, notes: null, priority: "normal", category: null, repeat: null }]);
    reply = t ? `⏰ Got it.\n✅ ${store.describeTask(t)}` : null;
    lanes = ["tasks"];
  } else if (f.kind === "thanks") {
    reply = "Anytime! 😊";
  }
  if (reply === null) return null;
  log(`> [${source}, fast] ${text}`);
  store.rememberExchange(text, forDisplay(reply), source, "pip", forAi(reply), lanes);
  const st = store.loadState();
  if (lanes.length) {
    st.lastLanes = lanes;
    store.saveState(st);
  }
  changed();
  return forDisplay(reply);
}

__setLimitDeps({ tell: (t) => tellMe(t) }); // "Claude's usage is back" goes to your self-chat

export const HELP = `*Your assistant*
Text me anything to do and I'll make tasks. Also:
• "tell Sam I'm running late" → I draft it, you approve
• "what did Mia say about the deposit" → I search your chats
• "send me the lease pdf" → I find the file
• send your syllabus or timetable, then "add my deadlines" → I list the dates, you say *yes*
• "applied to Zomato for SDE intern", "interview at Zomato on 20 Nov 10am" → */apps* tracks them (*/apps check* looks in your email)
• "make flashcards for OS unit 3" → a study pack from your notes (after your yes)
• "#study what's due this week?" → a separate conversation per topic (*#main* to go back, */topics* lists them)
• */know* · "what do you know about Ling?" → what Pip knows and how things connect (*/unlearn N* fixes a wrong link)
• *@coder* / *@study* / *@coach* / *@writer* … → talk to one of your bots (*/bots* lists them, *@pip* comes back)
• */council should I…* → Claude, Codex and Gemini each answer and I sum them up · */team build…* → several bots on one job
• */recall os notes* → what we said about it in earlier chats (I look there myself when it helps)
• "remember my mom is Mama 💕 on WhatsApp" → I'll remember it
• "/ask why is the sky blue?" → normal Claude Haiku answer (*/haiku* to stay in Haiku chat, */pip* to come back)
• "send me my resume from my laptop", "take a screenshot", "how's my battery" → done right away
• "shut down my laptop", "/run organise my downloads" → I ask for your *yes* first
• "make a pixel platformer in a folder called game on my desktop, use opus to plan and sonnet to code, then run it" → a background job (after your yes)
• "/dev the /week list skips Sundays" → I fix or improve my own code in a separate copy, tell you what was wrong and how I fixed it, and go live by myself once my checks pass (*/dev* lists them)
Laptop: */screenshot*  */status*  */lock*  */pc name*  */doc words* (search inside documents)  */get-pc name*  */open x*  */run task*  */jobs* (with progress)  */line* (jobs kept from before a restart)  */stop N*  */rerun N*  */shutdown*  */restart*  */sleep*  */cancel*
Email (only when you ask): */mail* (anything new?) · "any update from Rahul?" · "any internship interviews?"
Chats: */chat Ling* (latest messages, checked live)  *? words* (search; digs deeper if needed)
Commands: */doctor* (health check)  */usage*  */new* (fresh chat)  */resume* (earlier chats)  */watch* (a screenshot every 30 min; */watch off*)  *what's on my screen?*  */daily 9:00 check whatsapp*  */smart auto off*  */web question* (look it up online)  */tasks*  */remove task N*  */clear tasks* (all of them, asks first)  */week* (next 7 days)  */drafts*  */memory*  */picks* (your "which one?" answers I reuse)  */quiet* (no "no reply yet" lines or 9 pm list)  */clean* (wipe the chat now)  */clear* (empty old chat, done tasks, old drafts, jobs and log; asks first)  *? words* (instant search)  */file name*  *send #N*  *discard #N*`;

// ---- your own commands ----
// These never go to the AI, so only you can approve a draft. Each handler looks at your message and returns a reply,
// or null if the message isn't for it; the first one that answers wins, in this order (the order matters: e.g. a
// reminder reply "10m" before anything else, yes/no answers before "send it"). `confirmSend` is the terminal's own
// y/n question; on WhatsApp you reply "yes".

// /help, /usage, /doctor, /new, /resume, /tasks, /drafts, /search, /chat, /memory, /forget, /file
async function basicCommands(text, lower) {
  let m;
  if (lower === "/help") return HELP;
  if (lower === "/usage") return `${usage.describe()}\n${codexPlanText()}\n_*/usage tools*: which models and efforts went well for which jobs._`;
  // What the learning router learned (src/router.js), from Pip's jobs and nightcrew's runs together.
  if (lower === "/usage tools") {
    const lines = learnedLines();
    return lines.length
      ? `🧭 *What I've learned about my models* (went well / tries, per role and kind of job):\n${lines.slice(0, 25).join("\n")}\n${codexPlanText()}`
      : `🧭 Nothing learned yet: after each job I note which model and effort it used and how it went.\n${codexPlanText()}`;
  }
  if (lower === "/doctor") return doctor();
  // The Matrix (docs/MATRIX.md): a practice run in a fake WhatsApp, in the background; the result comes to your chat.
  if (lower === "/matrix") return startMatrix({ manual: true, notify: (t) => tellMe(t) }).text;
  if (lower === "/matrix last") return lastReport();
  // nightcrew on self-fixes too big for a quick fix (src/crew.js).
  if (/^\/crew\b/.test(lower)) return crewCommand(lower) ?? "🌙 */crew*, */crew #N*, */crew now* or */crew drop N*.";
  if (lower === "/selftest") return selfTest();
  if (FRESH_CHAT.test(lower)) return freshChat();
  // /resume lists past conversations; /resume N continues one (like Claude Code's /resume).
  if ((m = lower.match(/^\/resume(?:\s+#?(\d+))?$/))) return resumeCommand(m[1]);
  if (lower === "/tasks") return `*Open tasks*\n${store.taskListText(store.openTasks())}`;
  if (lower === "/drafts") {
    const pending = store.loadDrafts().drafts.filter((d) => d.status === "pending");
    return pending.length ? pending.map((d) => `📝 #${d.id} to ${d.toName}: “${d.text}”`).join("\n") : "No drafts waiting.";
  }
  if ((m = lower.match(/^(?:\/search\s+|\?\s*)(.+)/))) return actions.search(m[1]); // instant, no AI
  if ((m = text.trim().match(/^\/chat\s+(.+?)(?:\s+(\d{1,2}))?$/i))) return actions.readChat(m[1], m[2]); // live, no AI
  if (lower === "/memory") {
    const facts = store.loadMemory().facts;
    return facts.length ? `🧠 *What I remember*\n${facts.map((f) => `#${f.id} ${f.text}`).join("\n")}\n(/forget N to remove)` : "🧠 I don't remember anything yet. Tell me things like “remember I work 9 to 6”.";
  }
  if ((m = lower.match(/^\/forget\s+#?(\d+)$/))) {
    const [f] = store.forget([Number(m[1])]);
    return f ? `🧠 Forgot: ${f.text}` : `⚠️ No memory #${m[1]}.`;
  }
  if ((m = lower.match(/^\/file\s+(.+)/))) return actions.findFile(m[1]);
  return null;
}

function freshChat() {
  const archived = startFreshChat(); // saved for /resume first; learning is saved in the background
  changed();
  // Clear the session that just ended from your WhatsApp self-chat (texts only: never photos, files, forwarded
  // messages or anything from before Pip). Owner's request, 2026-11-09; see deleteSessionTexts.
  const ids = store.takeSessionMsgs();
  let cleaning = "";
  if (ids.length && status.whatsapp === "ready") {
    cleaning = ` I'm clearing the last chat's ${ids.length} message${ids.length === 1 ? "" : "s"} from WhatsApp (it's saved on the laptop: */resume* brings it back here).`;
    setTimeout(async () => {
      const r = await deleteSessionTexts(ctx.wa, ids).catch((e) => ({ deleted: 0, skipped: ids.length, error: e?.message }));
      log(`Cleared ${r.deleted} message(s) of the last session from your self-chat${r.skipped ? ` (${r.skipped} left: not plain texts, starred or already gone)` : ""}.`);
    }, 1500);
  }
  return `✨ Fresh chat!${archived ? " I'm saving what I learned to my notes in the background." : ""}${cleaning} Your tasks, drafts and memory are still here.`;
}

function resumeCommand(n) {
  const list = store.listSessions(10);
  if (!list.length) return "No earlier conversations yet. A conversation is saved each time you start a fresh chat (*/new*).";
  if (!n) {
    return `🗂️ *Earlier conversations* (newest first)\n${list.map((s, i) => `${i + 1}) ${s.ended} · “${s.title}” · ${s.count} message${s.count === 1 ? "" : "s"}`).join("\n")}\nType */resume N* to continue one. The chat you're in now is saved first.`;
  }
  const pick = list[Number(n) - 1];
  if (!pick) return `There's no conversation #${n}. Type */resume* to see the list.`;
  const s = store.resumeSession(pick.id);
  changed();
  core.emit("resumed", s);
  return s ? `↩️ Back in your conversation from ${s.ended}: “${s.title}” (${s.count} messages). Carry on where you left off.` : "⚠️ Couldn't open that conversation.";
}

// Laptop commands (typed by you). Safe ones run now; the rest ask for your yes.
function laptopCommands(text, lower, { confirmSend }) {
  let m;
  if (lower === "/screenshot") return runLaptop("screenshot");
  if (lower === "/status" || lower === "/battery") return runLaptop("status");
  if (lower === "/lock") return runLaptop("lock");
  if (/^(?:\/cancel|cancel\s+(?:the\s+)?(?:shutdown|restart))[\s.!]*$/.test(lower)) return runLaptop("cancel_shutdown");
  if ((m = text.trim().match(/^\/pc\s+(.+)/i))) return runLaptop("find_file", m[1]);
  if ((m = text.trim().match(/^\/doc\s+(.+)/i))) return runLaptop("search_text", m[1]); // text inside documents
  if ((m = text.trim().match(/^\/get-pc\s+(.+)/i))) return runLaptop("send_file", m[1]);
  if ((m = lower.match(/^\/(shutdown|restart|sleep)$/))) return laptopAction(m[1], null, { confirmSend });
  if ((m = text.trim().match(/^\/open\s+(.+)/i))) return laptopAction("open", m[1], { confirmSend });
  if ((m = text.trim().match(/^\/run\s+([\s\S]+)/i))) return laptopAction("task", m[1], { confirmSend });
  return null;
}

// /why, and 👎 / "wrong" / "wrong: I wanted …": keep the last answer as a mistake to learn from (src/learning.js).
// While Pip is waiting for your answer to a question, "wrong one" is that answer, so only 👎 counts then.
function feedbackCommands(text, lower) {
  if (lower === "/why") return describeTrace(lastTrace());
  const fb = parseFeedback(text);
  if (!fb || !(fb.thumbsDown || !store.getPending())) return null;
  const t = lastTrace();
  if (!t) return "There's no answer of mine to flag yet.";
  const e = addFeedback(t, fb.note);
  log(`Mistake #${e.id} flagged: "${t.you}"${fb.note ? ` (wanted: ${fb.note})` : ""}`);
  return `📝 Noted as mistake #${e.id}: “${t.you.slice(0, 80)}” (${(t.did || []).join("; ") || "my answer"}).${fb.note ? "" : "\nIf you like, tell me what you wanted: *wrong: …*"}\nSay */dev mistake ${e.id}* and I'll fix why it happened and add it to my tests, so it doesn't happen again.`;
}

const PROJECTS_HELP = `💻 *Projects from WhatsApp*
• "status of study planner" → asks that project's own session where it stands and what's next (read-only, no yes needed)
• "carry on with study planner: add a login page" → after your *yes*, continues in a copy of its session
• "start a new project called expense tracker, a web app for my spending, make a github repo" → after your *yes*: folder, git, first version, private GitHub repo
*GitHub, one-time setup on the laptop:* open a terminal and run *winget install GitHub.cli*, then *gh auth login* and sign in.`;

// Jobs and projects, and /mail.
function jobCommands(text, lower, { confirmSend }) {
  let m;
  if (lower === "/jobs" || lower === "/job") return listJobs();
  // The job line kept from before a restart (src/job-line.js): "/line", "/line go", "/line drop".
  if ((m = lower.match(/^\/line(?:\s+(\S+))?[\s.!]*$/))) return lineCommand(m[1] || "");
  if (lower === "/projects") return describeProjects();
  if (lower === "/projects help") return PROJECTS_HELP;
  // "#5 use the blue one": your answer to a job that stopped to ask you something. It continues with your answer.
  if ((m = text.trim().match(/^#(\d+)\s+([\s\S]{1,1000})$/))) return continueJob(Number(m[1]), m[2].trim(), { confirmSend });
  // /rerun N: start an earlier job again with the same instructions (like any job: straight away unless dangerous).
  // "/rerun N chrome": the same, in your Chrome (you typed "chrome": your words decide, CLAUDE.md 2b).
  if ((m = lower.match(/^\/rerun\s+#?(\d+)(\s+(?:in\s+|with\s+)?chrome)?[\s.!]*$/))) {
    const old = store.recentJobs().find((j) => String(j.id) === m[1]);
    if (!old?.task || old.task === "(earlier job)") return `⚠️ I don't have the instructions for job #${m[1]} any more.`;
    return laptopAction("task", old.task, { confirmSend, chrome: Boolean(m[2]) });
  }
  // "use chrome" / "try again in chrome" right after a job that couldn't reach the web (no browser): that job again,
  // in your Chrome, after your yes (real miss, 2026-11-13: job #13 couldn't reach claude.ai and said "try again").
  if (/^(?:(?:ok(?:ay)?|then|so|yes)[\s,]+)?(?:use|try(?: it)?(?: again)?(?: in| with| using)?|do it(?: again)?(?: in| with| using)?|run it(?: again)?(?: in| with| using)?|open it in)\s+(?:my\s+)?chrome[\s.!?]*$/.test(lower)) {
    const old = needsBrowser();
    if (old) return laptopAction("task", old.task, { confirmSend, chrome: true });
  }
  // Self-fixes (src/dev.js): "/dev <what to fix or add>" asks for your yes; "/dev #N …" carries one on in its copy;
  // "ship N" makes one live (your typed word is the go-ahead); "drop N" throws one away. /dev alone lists them.
  if (lower === "/dev") return devAction("");
  if (lower === "/dev all") return describeDev(undefined, 30, { all: true }); // with the ones /clear dev hid
  if (lower === "/mistakes") return describeMistakes();
  // What Pip learned to answer for you when a job asks the same thing again (src/decisions.js).
  if (lower === "/answers") return describeAnswers();
  if ((m = lower.match(/^\/forget-answer\s+#?(\d+)$/))) {
    const gone = forgetAnswer(Number(m[1]));
    return gone ? `🧠 Forgot: “${gone.question.slice(0, 80)}” → “${gone.answer.slice(0, 60)}”. Next time a job asks that, I'll ask you.` : `⚠️ No learned answer #${m[1]}. */answers* lists them.`;
  }
  // "/dev mistakes" (the open ones) · "/dev mistake 3" · "/dev mistakes 1 4": fix why they happened (asks first).
  if ((m = lower.match(/^\/dev\s+mistakes?((?:[\s,#]+\d+)*)(?:\s+use\s+\w+)?[\s.!]*$/))) {
    const ids = (m[1].match(/\d+/g) || []).map(Number);
    return fixMistakes(ids, { confirmSend, model: (lower.match(/\buse\s+(opus|sonnet|haiku|sol|terra|astra)\b/) || [])[1] || null });
  }
  if ((m = text.trim().match(/^\/dev\s+#(\d+)\s+([\s\S]{1,1000})$/i))) return continueDev(Number(m[1]), m[2].trim());
  if ((m = text.trim().match(/^\/dev\s+(\S[\s\S]{0,1499})$/i))) return devAction(m[1], { confirmSend });
  if ((m = lower.match(/^\/?ship\s+#?(\d+)(\s+anyway)?[\s.!]*$/))) return shipDev(Number(m[1]), { anyway: Boolean(m[2]) });
  if ((m = lower.match(/^\/?drop\s+#?(\d+)[\s.!]*$/))) return dropDev(Number(m[1]));
  if (lower === "/mail" || lower === "/mail now") return mailCheck(); // only when you ask
  if (/^\/cal(?:endar)?\b/.test(lower)) return calCommand(text); // your Google Calendar, read-only (src/calendar.js)
  if ((m = lower.match(/^(?:\/stop|stop\s+job|cancel\s+job)\s+#?(\d+)[\s.!]*$/))) return stopJob(Number(m[1]));
  return null;
}

// "make flashcards for OS unit 3", "practice questions on DBMS": a study pack, decided by code from your own words
// (src/study.js). It's a laptop job, so it waits for your yes like any job.
function studyCommand(text, lower, { confirmSend }) {
  return isStudyRequest(text) && text.trim().length < 200 ? laptopAction("task", text.trim(), { confirmSend }) : null;
}

// /done N, /del N, /remove task N
function taskShortcuts(text, lower) {
  let m;
  if ((m = lower.match(/^\/done\s+#?(\d+)$/))) {
    const [t] = store.setDone([Number(m[1])], true);
    changed();
    return t ? `☑️ Done: #${t.id} ${t.title}` : `⚠️ No task #${m[1]}.`;
  }
  // "/del 3", "/remove task 1", "/remove tasks 2 5", "/delete #4" (owner's request, 2026-11-12: "remove a specific one
  // like /remove task 1"). All of them: /clear tasks (asks first, src/clear.js).
  if ((m = lower.match(/^\/(?:del|delete|remove|rm)\s+(?:(?:the\s+)?tasks?\s+)?(#?\d+(?:(?:\s*,\s*|\s+and\s+|\s+)#?\d+)*)[\s.!]*$/))) {
    const want = [...new Set(m[1].match(/\d+/g).map(Number))];
    const gone = store.deleteTasks(want);
    changed();
    const missing = want.filter((id) => !gone.some((t) => t.id === id));
    const lines = gone.map((t) => `🗑️ Removed: #${t.id} ${t.title}`);
    if (missing.length) lines.push(`⚠️ No task ${missing.map((id) => `#${id}`).join(", ")}.`);
    return lines.join("\n");
  }
  if (/^\/(?:remove|rm)\s+(?:all\s+)?(?:the\s+)?tasks?[\s.!]*$/.test(lower)) return "Which one? */remove task 3* removes task #3 (the Tasks tab shows the numbers). To remove all of them: */clear tasks*.";
  return null;
}

// Tells the screen something changed when a handler answered.
const withChange = (fn) => async (...args) => {
  const r = await fn(...args);
  if (r !== null && r !== undefined) changed();
  return r;
};

const HANDLERS = [
  basicCommands,
  laptopCommands,
  (text) => watchCommand(text), // /watch: a screenshot every N minutes (src/watch.js)
  (text) => dailyCommand(text), // /daily 9:00 check whatsapp (read-only, src/daily.js)
  feedbackCommands,
  jobCommands,
  withChange((text) => answerReminder(text)), // "10m", "1h", "tmrw", "done" within an hour of a reminder (src/reminders.js)
  (text) => picksCommand(text), // /picks, /unpick (src/picks.js)
  withChange((text, lower, opts) => answerPick(text, opts)), // "2" / "Sam Lee" to "which one?" (src/answers.js)
  (text) => sameFolder(text), // "same" to "Where should I save it?"
  (text) => deadlinesMessage(text), // "add my deadlines", /week (src/deadlines.js)
  studyCommand,
  (text) => quietCommand(text), // /quiet, /quiet off (src/followups.js)
  (text) => topicsCommand(text), // /topics, /topics drop name (src/topics.js)
  (text) => cleanCommand(text), // /clean: wipes the chat now (src/clear.js)
  (text) => clearCommand(text), // /clear, /clear tasks… (asks first; src/clear.js)
  (text) => botsCommand(text), // /bots, /bots add name: …, /bots remove name (src/bots.js)
  (text) => councilCommand(text, { smart: thinkHarder(text.replace(/^\/council\s*/i, "")).on }), // /council question: Claude, Codex and Gemini answer, a chair sums up
  (text, lower, opts) => teamCommand(text, opts), // /team job: several bots build parts at once, one joins them (after your yes)
  (text) => recallCommand(text), // /recall words: what Pip finds in your earlier conversations (src/recall.js)
  (text) => knowCommand(text), // /know, /know Ling, "what do you know about Ling?", /unlearn N (src/graph.js)
  (text) => appsMessage(text), // /apps…, "applied to X", "interview at X on…" (src/apps.js)
  (text) => answerUpdatePick(text), // "2" / "all" / "the job" to "update on which one?" (src/activity.js)
  (text, lower, opts) => answerWaiting(text, opts), // yes/no to the question Pip is waiting on (src/answers.js)
  (text, lower, opts) => draftCommand(text, opts), // "send it", "send #N", "discard #N"
  taskShortcuts,
  (text) => webCommand(text), // "google X", "look up X", /web X: a sealed read-only lookup (src/web.js)
  (text) => typoReply(text), // "/jbos" → "did you mean /jobs?" (never runs the guess; src/command-list.js)
];

export async function command(text, { confirmSend, voice = false } = {}) {
  const lower = text.trim().toLowerCase();
  for (const handle of HANDLERS) {
    const reply = await handle(text, lower, { confirmSend, voice });
    if (reply !== null && reply !== undefined) return reply;
  }
  return null;
}

// Instant commands: local, quick, no AI. They skip the queue so they never wait behind a Claude request.
// (Sends, yes/no answers, laptop actions that need a yes, /ask and /run stay in the queue to keep order safe.)
export const INSTANT = /^(?:\/(?:help|usage|doctor|tasks|week|apps|topics|know|quiet|quiet on|quiet off|unquiet|drafts|memory|picks|status|battery|haiku|pip|cancel|jobs?|dev|mistakes|answers|resume|why|watch|unwatch|daily)$|\/(?:search|chat|pc|doc|forget|unpick|unlearn|know|done|del|delete|remove|rm|discard|stop|resume|watch|daily)\s|\?)/;
export function isInstant(text) {
  const lower = String(text).trim().toLowerCase();
  return INSTANT.test(lower) || FRESH_CHAT.test(lower);
}

// Doesn't wait in line behind a slow Claude answer: instant commands, and the fast path's quick lookups ("did Ling
// reply?", "check whatsapp", "battery?", a screenshot, "remind me in 10 min…"), which code answers without AI. Not
// while Pip is waiting for your yes/no (that answer must stay in order) and not in plain Haiku chat.
export function skipsQueue(text) {
  if (splitBot(text)) return false; // talking to a bot keeps its place in line too
  if (splitTopic(text).topic) return false; // switching topic keeps its place in line, so messages stay in order
  if (isInstant(text) || isReminderReply(text)) return true;
  const q = store.getPending(); // "2" / "Sam Lee" answering "which one?" is answered by code: no need to wait
  if (q?.pick && !store.isConfirm(q) && choose(text, q.pick.options.map((o) => o.name)) >= 0) return true;
  return chatMode() !== "haiku" && !store.isConfirm(store.getPending()) && parseFast(text) !== null;
}

// Typed in the terminal. Commands run directly; anything else goes to Claude.
export function ask(text, { confirmSend } = {}) {
  if (skipsQueue(text)) return route(text, "terminal", { confirmSend, quick: true });
  const item = track(text, "terminal"); // visible on screen right away
  return enqueue(() => route(text, "terminal", { confirmSend, item })).finally(() => untrack(item));
}


export function doctor() {
  const s = usage.summary();
  const claude = findClaude();
  return [
    "🩺 *Pip health check*",
    `WhatsApp: ${status.whatsapp}${status.name ? ` as ${status.name}` : ""}`,
    `My ids: ${[...myIds].join(", ") || "unknown"}`,
    `Self-chat: ${ctx.selfChatId || "unknown"}`,
    `Last message from your self-chat: ${health.lastSelfMessage || "none yet"}`,
    `Last WhatsApp message seen: ${health.lastAnyMessage || "none yet"}`,
    `Self-test: ${health.selfTest}`,
    `WhatsApp Web parts Pip uses: ${health.waParts || "not checked yet"}`,
    `Watchdog: ${health.watchdog || "all good"}${health.lastWatchdogCheck ? ` (last check ${health.lastWatchdogCheck})` : ""}`,
    `Claude: ${useApi ? "API key" : claude ? `Claude Code (${claude}) · ${warmCount()} ready and waiting` : "Claude Code NOT FOUND"}`,
    `Search index: ${index.count().toLocaleString()} messages${status.indexing ? ` (indexing ${status.indexing.done}/${status.indexing.total})` : ""}`,
    `Plan usage (est.): session ~${Math.round(s.session.pct * 100)}%, week ~${Math.round(s.week.pct * 100)}%`,
    `Chat mode: ${chatMode()}`,
    `Gmail: only when you ask · ${status.mail || "not checked yet"}`,
    `Laptop jobs running: ${status.jobsRunning || 0}`,
    `Mistakes kept to learn from: ${(() => { const f = listFeedback(); const auto = f.filter((e) => e.auto).length; return `${f.length}${auto ? ` (${auto} I noticed myself)` : ""}`; })()}`,
    `Settings changed from the defaults: ${changedSettings().map((c) => `${c.name}=${c.value}`).join(", ") || "none"}`,
  ].join("\n");
}
