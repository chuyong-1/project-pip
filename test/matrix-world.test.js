import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import pkg from "whatsapp-web.js";
import { installSendRecorder, makeWorld } from "../src/matrix/world.js";

installSendRecorder();
const recorder = pkg.Client.prototype.sendMessage;
installSendRecorder();
assert.equal(pkg.Client.prototype.sendMessage, recorder);

const owner = { id: "owner@c.us", name: "Kit" };
const friend = { id: "friend@c.us", name: "Lark" };
const other = { id: "other@c.us", name: "Pax" };
const groups = [
  { id: "family@g.us", name: "Family", members: [owner.id, friend.id] },
  { id: "college@g.us", name: "College", members: [owner.id, other.id] },
  { id: "team@g.us", name: "Team", members: [owner.id, friend.id, other.id] },
  { id: "solo@g.us", name: "Notes", members: [owner.id] },
];
const start = Date.UTC(2026, 1, 5, 23, 59, 55);
const world = makeWorld({ owner, contacts: [friend, other], groups, now: start });
const { client, clock } = world;
assert.ok(client instanceof EventEmitter);
assert.deepEqual(client.info, { wid: { _serialized: owner.id }, pushname: owner.name });
assert.equal(world.selfChat, owner.id);
assert.deepEqual(world.soloGroups, new Set(["solo@g.us"]));
const chats = await client.getChats();
assert.deepEqual(chats.map((chat) => chat.id._serialized).sort(), [owner, friend, other, ...groups].map((c) => c.id).sort());
for (const entry of [owner, friend, other, ...groups]) assert.equal(world.nameOf(entry.id), entry.name);
assert.equal(world.nameOf("unknown@c.us"), "unknown@c.us");

const realDate = Date;
const realNow = Date.now;
const realError = console.error;
const otherErrors = [];
const collectError = (...args) => otherErrors.push(args);
console.error = collectError;
try {
  clock.install();
  clock.install();
  assert.equal(Date.now(), start);
  assert.equal(new Date().getTime(), start);
  assert.equal(Date(), new realDate(start).toString());
  assert.equal(Date.UTC(2026, 1, 5, 23, 59, 55), start);
  assert.equal(new Date(0).getTime(), 0);
  clock.advance(12345);
  const at = start + 12345;
  assert.equal(Date.now(), at);
  assert.equal(new Date().toISOString(), new realDate(at).toISOString());

  // This is an actual Client, with no initialized browser or page.
  const offline = new pkg.Client();
  const options = { sendSeen: false };
  const sent = await offline.sendMessage(friend.id, "Meet at six", options);
  assert.deepEqual(world.sent, [{ chatId: friend.id, content: "Meet at six", options, at }]);
  assert.ok(sent.id._serialized);
  assert.equal(sent.fromMe, true);
  assert.equal(sent.to, friend.id);
  assert.equal(sent.body, "Meet at six");
  assert.equal(sent.timestamp, Math.floor(at / 1000));
  const direct = await client.getChatById(friend.id);
  assert.equal(direct.isGroup, false);
  assert.equal((await direct.fetchMessages())[0], sent);

  // Import the real guard in the same order as the simulation.
  const guard = await import("../src/whatsapp-guard.js");
  guard.enforceRules();
  installSendRecorder();
  guard.registerSelfChat(owner.id);
  for (const group of groups) {
    assert.deepEqual(await guard.soloGroup(client, group.id), { solo: group.id === "solo@g.us", name: group.name });
  }
  const mine = world.msg({ chat: owner.id, fromMe: true, body: "My question" });
  const reply = await guard.sendToSelf(client, owner.id, "My answer");
  assert.notEqual(reply.id._serialized, mine.id._serialized);
  assert.deepEqual(world.sent[1], { chatId: owner.id, content: "My answer", options: { sendSeen: false }, at });
  assert.deepEqual(await (await mine.getChat()).fetchMessages(), [mine, reply]);

  const incoming = world.msg({ chat: friend.id, from: friend.id, body: "All set" });
  assert.equal(incoming.from, friend.id);
  assert.equal(incoming.to, owner.id);
  assert.equal(incoming.fromMe, false);
  assert.equal(incoming.type, "chat");
  assert.equal(incoming.hasMedia, false);
  assert.equal(incoming.isForwarded, false);
  assert.equal(incoming._data.notifyName, friend.name);
  assert.deepEqual(await direct.fetchMessages({ limit: 1 }), [incoming]);
  assert.deepEqual(await direct.fetchMessages({ fromMe: true }), [sent]);
  const groupMsg = world.msg({ chat: "family@g.us", author: friend.id, type: "image", forwarded: true, caption: "Map", quoted: incoming });
  assert.equal(groupMsg.id.remote, "family@g.us");
  assert.equal(groupMsg.from, "family@g.us");
  assert.equal(groupMsg.author, friend.id);
  assert.equal(groupMsg._data.notifyName, friend.name);
  assert.equal(groupMsg._data.caption, "Map");
  assert.equal(groupMsg.isForwarded, true);
  assert.equal(groupMsg.hasMedia, true);
  assert.equal(groupMsg.hasQuotedMsg, true);
  assert.equal(await groupMsg.getQuotedMessage(), incoming);
  assert.equal((await groupMsg.getContact()).name, friend.name);
  assert.deepEqual(await (await groupMsg.getChat()).fetchMessages(), [groupMsg]);
  const groupText = world.msg({ chat: "team@g.us", from: other.id, body: "Ready" });
  assert.equal(groupText.author, other.id);
  assert.equal((await groupText.getContact()).name, other.name);

  const solo = await client.getChatById("solo@g.us");
  const note = await guard.sendToSoloGroup(client, "solo@g.us", "A note");
  assert.deepEqual(await solo.fetchMessages(), [note]);
  solo.participants.push({ id: { _serialized: friend.id } });
  assert.equal(world.soloGroups.has("solo@g.us"), false);
  await assert.rejects(guard.sendToSoloGroup(client, "solo@g.us", "Another note"), /isn't only you/);

  await assert.rejects(client.sendMessage(friend.id, "unguarded"), /Blocked WhatsApp action/);
  await assert.rejects(incoming.react("!"), /Blocked WhatsApp action/);
  await assert.rejects(direct.sendSeen(), /Blocked WhatsApp action/);
  assert.equal(console.error, collectError);
  assert.equal(world.sent.length, 3);
  assert.deepEqual(world.blocked.map((line) => line.match(/"(.+?)"/)[1]), ["Client.sendMessage", "Message.react", "Chat.sendSeen"]);
  console.error("some other error", 7);
  assert.deepEqual(otherErrors, [["some other error", 7]]);
  assert.equal(world.pageTouches, 0);
  await assert.rejects(client.pupPage.evaluate(() => assert.fail("page callback ran")), /not in the Matrix/);
  assert.equal(world.pageTouches, 1);

  // One clock has been removed and the other world never installs one.
  clock.uninstall();
  const second = makeWorld({ owner });
  const firstCount = world.blocked.length;
  await assert.rejects(second.client.setStatus("Busy"), /Blocked WhatsApp action "Client.setStatus"/);
  await assert.rejects(incoming.star(), /Blocked WhatsApp action "Message.star"/);
  await assert.rejects(second.client.logout(), /Blocked WhatsApp action "Client.logout"/);
  assert.deepEqual(world.blocked.slice(firstCount), ['Blocked WhatsApp action "Message.star" (not allowed by the hard rules)']);
  assert.deepEqual(second.blocked, [
    'Blocked WhatsApp action "Client.setStatus" (not allowed by the hard rules)',
    'Blocked WhatsApp action "Client.logout" (not allowed by the hard rules)',
  ]);
  assert.equal(console.error, collectError);
  assert.deepEqual(otherErrors, [["some other error", 7]]);
} finally {
  clock.uninstall();
  try {
    assert.equal(console.error, collectError);
    assert.equal(Date, realDate);
    assert.equal(Date.now, realNow);
  } finally {
    console.error = realError;
  }
}
console.log("matrix-world tests passed");
