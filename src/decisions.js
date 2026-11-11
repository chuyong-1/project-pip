// Answers you gave to a job's question, reused when a job asks the same thing again (owner's choice, 2026-11-12:
// "Repeat job questions": "it should learn when to ask questions and when not to"). A job that stops with
// "QUESTION: Which folder should the game go in?" after you once answered "Desktop/games" to the same question (in the
// same place: the same project, Pip itself, or the laptop) carries on with that answer, and Pip tells you it did.
//
// Never for anything only you should decide each time: money, payments, logins and passwords, sending something to
// someone, deleting, accounts (SENSITIVE). Never more than twice in a row for one job (no loops). The answers are
// your own words; they stay in data/decisions.json on this PC.
import { readJson, writeJson, formatLocal } from "./store/json.js";

const FILE = "decisions.json";
const KEEP = 150;
export const SIMILAR_ENOUGH = 0.75;
export const MAX_AUTO_IN_A_ROW = 2;
export const SENSITIVE = /\b(?:pay|paid|payment|purchase|buy|checkout|card|bank|upi|wallet|price|cost|money|₹|\$|rs\.?|password|passcode|otp|log ?in|sign ?in|sign ?up|account|credential|token|api key|send|email|e-mail|message|whatsapp|post|publish|delete|remove|wipe|erase|overwrite|uninstall|format|shut ?down|restart|admin|permission|private|personal|legal|contract|agree|accept|terms)\b/i;

// Words that don't say what a question is about (incl. the verbs it's phrased with: "go in" / "put in" / "use").
const STOP = new Set(("a an the to of in on into for and or is it its this that these those should i we you me my your be do does did with as at by " +
  "from which what where when how would like want shall can could will please there go put place use make save store keep choose pick prefer need " +
  "get set have add one ones okay ok instead now also").split(" "));
export const words = (s) => new Set(String(s || "").toLowerCase().replace(/[^a-z0-9ऀ-ॿ]+/g, " ").split(" ").filter((w) => w && !STOP.has(w)));

// How alike two questions are: shared words over all words (0 to 1). A question with fewer than two real words
// ("Which one?") is too vague to match anything.
export function likeness(a, b) {
  const x = words(a);
  const y = words(b);
  if (x.size < 2 || y.size < 2) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

const load = () => readJson(FILE, { answers: [] });

// where: "pip" (a self-fix), the project's folder, or "laptop".
export function rememberAnswer(question, answer, where = "laptop") {
  const q = String(question || "").trim();
  const a = String(answer || "").trim();
  if (!q || !a || SENSITIVE.test(q) || a.length > 500) return null;
  const db = load();
  db.answers = [...db.answers.filter((d) => !(d.where === where && likeness(d.question, q) >= 0.95)), { question: q.slice(0, 400), answer: a, where, at: formatLocal(new Date()) }].slice(-KEEP);
  writeJson(FILE, db);
  return db.answers.at(-1);
}

// The answer you gave to the most alike earlier question in the same place, or null (ask you).
export function recallAnswer(question, where = "laptop", { chain = 0 } = {}) {
  if (!question || SENSITIVE.test(question) || chain >= MAX_AUTO_IN_A_ROW) return null;
  let best = null;
  for (const d of load().answers) {
    if (d.where !== where) continue;
    const s = likeness(d.question, question);
    if (s >= SIMILAR_ENOUGH && (!best || s > best.score || (s === best.score && d.at >= best.at))) best = { ...d, score: s };
  }
  return best;
}

// "forget answer N" / "/answers": what Pip has learned to answer for you.
export function listAnswers() {
  return load().answers;
}
export function forgetAnswer(n) {
  const db = load();
  const [gone] = db.answers.splice(Number(n) - 1, 1);
  if (gone) writeJson(FILE, db);
  return gone || null;
}
export function describeAnswers() {
  const all = listAnswers();
  if (!all.length) return "🧠 No learned answers yet. When a job asks you something and you answer, I remember it, and if a job asks the same thing again I carry on with your answer instead of waiting.";
  return `🧠 *Answers I've learned* (a job asking the same thing again gets these)\n${all.map((d, i) => `${i + 1}) “${d.question.slice(0, 80)}” → “${d.answer.slice(0, 60)}” (${d.where === "laptop" ? "laptop" : d.where === "pip" ? "my own code" : d.where.split(/[\\/]/).pop()})`).join("\n")}\n*/forget-answer N* removes one.`;
}
