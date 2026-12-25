/* وَنّسهااا 1.0 — browser connection adapter
   Load Socket.IO client before this file, then configure:
   WanneshaaOnline.connect("https://YOUR-SERVER");
*/
(function (global) {
  "use strict";
  let socket = null, currentRoom = null;
  const listeners = new Map();
  function emit(name, data) {
    if (!socket || !socket.connected) return Promise.reject(new Error("لا يوجد اتصال بالخادم."));
    return new Promise((resolve, reject) => {
      socket.timeout(8000).emit(name, data || {}, (err, result) => {
        if (err) return reject(new Error("انتهت مهلة الاتصال بالخادم."));
        if (!result || !result.ok) return reject(new Error(result && result.error || "تعذر تنفيذ الطلب."));
        resolve(result);
      });
    });
  }
  const api = {
    connect(url) {
      if (!global.io) throw new Error("مكتبة الاتصال غير محملة.");
      if (socket) socket.disconnect();
      socket = global.io(url, { transports: ["websocket", "polling"], reconnection: true, reconnectionAttempts: Infinity });
      socket.on("room:update", data => { currentRoom = data; fire("room", data); });
      socket.on("rooms:update", data => fire("rooms", data));
      socket.on("game:started", data => fire("started", data));
      socket.on("game:state", data => fire("state", data));
      socket.on("game:action", data => fire("action", data));
      socket.on("connect", () => fire("connection", { connected: true }));
      socket.on("disconnect", reason => fire("connection", { connected: false, reason }));
      socket.on("connect_error", error => fire("error", { message: error.message }));
      return socket;
    },
    on(event, fn) { if (!listeners.has(event)) listeners.set(event, new Set()); listeners.get(event).add(fn); return () => listeners.get(event).delete(fn); },
    createRoom(data) { return emit("room:create", data); },
    joinRoom(code, playerName) { return emit("room:join", { code, playerName }); },
    setReady(ready) { return emit("room:ready", { ready }); },
    setTeam(playerId, team) { return emit("room:team", { playerId, team }); },
    startGame() { return emit("game:start", {}); },
    publishState(state) { return emit("game:state", { state }); },
    sendAction(action, data) { return emit("game:action", { action, data }); },
    leaveRoom() { if (socket && socket.connected) socket.emit("room:leave"); currentRoom = null; },
    getRoom() { return currentRoom; },
    isConnected() { return !!(socket && socket.connected); },
    disconnect() { if (socket) socket.disconnect(); socket = null; currentRoom = null; }
  };
  function fire(event, value) { (listeners.get(event) || []).forEach(fn => { try { fn(value); } catch (e) { console.error(e); } }); }
  global.WanneshaaOnline = api;
})(window);
