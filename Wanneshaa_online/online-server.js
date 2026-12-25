// وَنّسهااا 1.0 — online room transport layer
// This service provides real-time room membership and event relay.
// Important: game rules/state must still be connected from the browser client.
"use strict";
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const path = require("path");
app.use("/sounds", express.static(path.join(__dirname, "sounds")));
for (const f of ["index.html", "online-client.js", "online-game.js"])
  app.get(f === "index.html" ? ["/", "/index.html"] : "/" + f, (_req, res) => res.sendFile(path.join(__dirname, f)));
app.get("/health", (_req, res) => res.json({ ok: true, rooms: rooms.size }));

const server = http.createServer(app);
const allowed = (process.env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
const io = new Server(server, {
  cors: { origin: allowed.length ? allowed : true, methods: ["GET", "POST"] },
  transports: ["websocket", "polling"]
});

const rooms = new Map();
const socketRoom = new Map();
const MAX_PLAYERS = 20;
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function makeCode() {
  for (let tries = 0; tries < 100; tries++) {
    let code = "";
    for (let i = 0; i < 6; i++) code += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(code)) return code;
  }
  throw new Error("Could not allocate room code");
}
function cleanName(value) {
  return String(value || "").replace(/[<>]/g, "").trim().slice(0, 18);
}
function publicRoom(room) {
  return {
    code: room.code, name: room.name, mode: room.mode,
    settings: room.settings, hostId: room.hostId,
    players: [...room.players.values()].map(p => ({
      id: p.id, name: p.name, team: p.team, ready: p.ready,
      connected: true
    })),
    phase: room.phase, updatedAt: room.updatedAt
  };
}
function sendRoom(room) {
  room.updatedAt = Date.now();
  io.to(room.code).emit("room:update", publicRoom(room));
}
function leaveCurrent(socket) {
  const code = socketRoom.get(socket.id);
  if (!code) return;
  const room = rooms.get(code);
  socketRoom.delete(socket.id);
  socket.leave(code);
  if (!room) return;
  room.players.delete(socket.id);
  if (!room.players.size) {
    rooms.delete(code);
    io.emit("rooms:update", listRooms());
    return;
  }
  if (room.hostId === socket.id) room.hostId = room.players.keys().next().value;
  sendRoom(room);
  io.emit("rooms:update", listRooms());
}
function listRooms() {
  return [...rooms.values()].filter(r => r.isPublic).map(r => ({
    code: r.code, name: r.name, mode: r.mode, count: r.players.size
  }));
}
function ack(cb, payload) { if (typeof cb === "function") cb(payload); }

io.on("connection", socket => {
  socket.emit("rooms:update", listRooms());

  socket.on("room:create", (payload = {}, cb) => {
    leaveCurrent(socket);
    const name = cleanName(payload.playerName);
    if (!name) return ack(cb, { ok: false, error: "اكتب اسم اللاعب أولاً." });
    const code = makeCode();
    const room = {
      code, name: cleanName(payload.roomName) || "غرفة الونسة",
      mode: String(payload.mode || "pvp").slice(0, 20),
      settings: payload.settings && typeof payload.settings === "object" ? payload.settings : {},
      hostId: socket.id, players: new Map(), phase: "lobby",
      isPublic: !!payload.isPublic, stateVersion: 0, updatedAt: Date.now()
    };
    room.players.set(socket.id, { id: socket.id, name, team: "navy", ready: false });
    rooms.set(code, room);
    socket.join(code); socketRoom.set(socket.id, code);
    sendRoom(room); io.emit("rooms:update", listRooms());
    ack(cb, { ok: true, room: publicRoom(room), playerId: socket.id });
  });

  socket.on("room:join", (payload = {}, cb) => {
    const code = String(payload.code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
    const name = cleanName(payload.playerName);
    const room = rooms.get(code);
    if (!name) return ack(cb, { ok: false, error: "اكتب اسم اللاعب أولاً." });
    if (!room) return ack(cb, { ok: false, error: "رمز الغرفة غير صحيح أو انتهت الغرفة." });
    if (room.players.size >= MAX_PLAYERS) return ack(cb, { ok: false, error: "الغرفة ممتلئة." });
    if ([...room.players.values()].some(p => p.name.toLowerCase() === name.toLowerCase()))
      return ack(cb, { ok: false, error: "هذا الاسم مستخدم داخل الغرفة." });
    leaveCurrent(socket);
    room.players.set(socket.id, { id: socket.id, name, team: room.players.size % 2 ? "wine" : "navy", ready: false });
    socket.join(code); socketRoom.set(socket.id, code);
    sendRoom(room); io.emit("rooms:update", listRooms());
    ack(cb, { ok: true, room: publicRoom(room), playerId: socket.id });
  });

  socket.on("room:ready", (payload = {}, cb) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack(cb, { ok: false, error: "أنت مو داخل غرفة." });
    const p = room.players.get(socket.id);
    if (p) p.ready = !!payload.ready;
    sendRoom(room); ack(cb, { ok: true });
  });

  socket.on("room:team", (payload = {}, cb) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room || room.hostId !== socket.id) return ack(cb, { ok: false, error: "هذا الإجراء للمضيف فقط." });
    const target = room.players.get(String(payload.playerId || ""));
    if (!target || !["navy", "wine"].includes(payload.team)) return ack(cb, { ok: false, error: "طلب غير صالح." });
    target.team = payload.team; sendRoom(room); ack(cb, { ok: true });
  });

  socket.on("game:start", (_payload = {}, cb) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room || room.hostId !== socket.id) return ack(cb, { ok: false, error: "المضيف فقط يستطيع بدء المباراة." });
    if (room.players.size < 2) return ack(cb, { ok: false, error: "تحتاج الغرفة إلى لاعبين اثنين على الأقل." });
    room.phase = "playing"; sendRoom(room);
    io.to(room.code).emit("game:started", { room: publicRoom(room), by: socket.id });
    ack(cb, { ok: true });
  });

  // Transport relay for the actual game state/actions once connected by the game UI.
  socket.on("game:state", (payload = {}, cb) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack(cb, { ok: false, error: "أنت مو داخل غرفة." });
    if (room.hostId !== socket.id) return ack(cb, { ok: false, error: "تحديث الحالة من المضيف فقط حالياً." });
    if (!payload || typeof payload !== "object") return ack(cb, { ok: false, error: "حالة غير صالحة." });
    room.stateVersion++;
    room.gameState = payload.state;
    io.to(room.code).emit("game:state", { version: room.stateVersion, state: room.gameState, by: socket.id });
    ack(cb, { ok: true, version: room.stateVersion });
  });
  socket.on("game:action", (payload = {}, cb) => {
    const room = rooms.get(socketRoom.get(socket.id));
    if (!room) return ack(cb, { ok: false, error: "أنت مو داخل غرفة." });
    io.to(room.code).except(socket.id).emit("game:action", {
      action: payload.action, data: payload.data, by: socket.id, at: Date.now()
    });
    ack(cb, { ok: true });
  });

  socket.on("room:leave", () => leaveCurrent(socket));
  socket.on("disconnect", () => leaveCurrent(socket));
});

const PORT = Number(process.env.PORT || 3000);
server.listen(PORT, "0.0.0.0", () => {
  console.log(`وَنّسهااا online server listening on ${PORT}`);
});
