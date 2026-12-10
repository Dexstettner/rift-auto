(() => {
  const script = document.currentScript;
  const TARGET_URL =
    script?.dataset?.targetUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/character";
  const SWITCH_URL =
    script?.dataset?.switchUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/character/switch";
  const FUSE_URL =
    script?.dataset?.fuseUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/items/fuse";
  const STAT_BASE_URL =
    script?.dataset?.statBaseUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/character/stats";
  const GEM_COMBINE_ALL_URL =
    script?.dataset?.gemCombineAllUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/gems/combine-all";
  const GEM_SUPREME_URL =
    script?.dataset?.gemSupremeUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/gems/supreme";
  const ENHANCE_PREVIEW_URL =
    script?.dataset?.enhancePreviewUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/items/enhance/preview";
  const ENHANCE_EXECUTE_URL =
    script?.dataset?.enhanceExecuteUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/me/items/enhance";
  const MISSIONS_URL =
    script?.dataset?.missionsUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/missions";
  const MISSIONS_CLAIM_URL =
    script?.dataset?.missionsClaimUrl ||
    "https://z6ywq6r3ub.execute-api.us-east-1.amazonaws.com/api/missions/claim";

  let debug = script?.dataset?.debug === "true";
  let currentEpoch = 0;

  function isSwitchUrl(url) {
    if (typeof url !== "string") return false;
    return url.startsWith(SWITCH_URL) || url.includes("/api/me/character/switch");
  }

  function isCharacterGetUrl(url) {
    if (typeof url !== "string") return false;
    if (isSwitchUrl(url)) return false;
    return url.startsWith(TARGET_URL);
  }

  function notifyCharacterSwitchStarted(meta = {}) {
    currentEpoch += 1;
    if (debug) console.log("[RiftStream Hook] Switch iniciado (epoch=" + currentEpoch + "):", meta);
    window.postMessage(
      {
        type: "RIFTSTREAM_CHARACTER_SWITCH_DETECTED",
        epoch: currentEpoch,
        ...meta
      },
      "*"
    );
    return currentEpoch;
  }

  function emitCharacterPayload(data, source, epoch) {
    if (!data || typeof data !== "object") return;
    window.postMessage(
      {
        type: "RIFTSTREAM_CHARACTER_FETCHED",
        source,
        epoch,
        payload: data
      },
      "*"
    );
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window || !event.data) return;
    const msg = event.data;

    if (msg.type === "RIFTSTREAM_SET_DEBUG") {
      debug = Boolean(msg.debug);
      return;
    }

    if (msg.type === "RIFTSTREAM_POLL_CHARACTER") {
      const pollEpoch = currentEpoch;
      fetch(TARGET_URL, { credentials: "include" })
        .then(async (res) => {
          const text = await res.text();
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (_) {
            body = text;
          }
          if (res.ok) {
            emitCharacterPayload(body, "poll", pollEpoch);
          } else {
            window.postMessage(
              {
                type: "RIFTSTREAM_CHARACTER_FETCH_ERROR",
                error: { status: res.status, body }
              },
              "*"
            );
          }
        })
        .catch((err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_CHARACTER_FETCH_ERROR",
              error: String(err)
            },
            "*"
          );
        });
      return;
    }

    if (msg.type === "RIFTSTREAM_POLL_MISSIONS" || msg.type === "RIFTSTREAM_MISSIONS_FETCH") {
      fetch(MISSIONS_URL, { credentials: "include" })
        .then(async (res) => {
          const text = await res.text();
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (_) {
            body = text;
          }
          if (msg.requestId) {
            window.postMessage(
              {
                type: "RIFTSTREAM_MISSIONS_FETCH_RESULT",
                requestId: msg.requestId,
                epoch: msg.epoch,
                status: res.status,
                ok: res.ok,
                body
              },
              "*"
            );
          } else if (res.ok) {
            window.postMessage(
              {
                type: "RIFTSTREAM_MISSIONS_FETCHED",
                source: "poll",
                epoch: currentEpoch,
                payload: body
              },
              "*"
            );
          }
        })
        .catch((err) => {
          if (msg.requestId) {
            window.postMessage(
              {
                type: "RIFTSTREAM_MISSIONS_FETCH_RESULT",
                requestId: msg.requestId,
                epoch: msg.epoch,
                status: 0,
                ok: false,
                body: null,
                error: String(err)
              },
              "*"
            );
          }
        });
      return;
    }

    if (msg.type === "RIFTSTREAM_TRIGGER_FUSE") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      fetch(FUSE_URL, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(msg.payload || {})
      })
        .then(async (res) => {
          const text = await res.text();
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (_) {
            body = text;
          }
          window.postMessage(
            {
              type: "RIFTSTREAM_FUSE_RESULT",
              epoch: msg.epoch,
              slot: msg.slot,
              rarity: msg.rarity,
              payload: msg.payload,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        })
        .catch((err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_FUSE_RESULT",
              epoch: msg.epoch,
              slot: msg.slot,
              rarity: msg.rarity,
              payload: msg.payload,
              status: 0,
              ok: false,
              body: null,
              error: String(err)
            },
            "*"
          );
        });
      return;
    }

    if (msg.type === "RIFTSTREAM_TRIGGER_STAT_UPGRADE") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      const url = `${STAT_BASE_URL}/${encodeURIComponent(msg.stat)}`;
      fetch(url, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(msg.payload || {})
      })
        .then(async (res) => {
          const text = await res.text();
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (_) {
            body = text;
          }
          window.postMessage(
            {
              type: "RIFTSTREAM_STAT_UPGRADE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              payload: msg.payload,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        })
        .catch((err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_STAT_UPGRADE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              payload: msg.payload,
              status: 0,
              ok: false,
              body: null,
              error: String(err)
            },
            "*"
          );
        });
      return;
    }

    if (msg.type === "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      fetch(GEM_COMBINE_ALL_URL, { credentials: "include" })
        .then(async (res) => {
          const text = await res.text();
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (_) {
            body = text;
          }
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        })
        .catch((err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_COMBINE_ALL_PREVIEW_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: String(err)
            },
            "*"
          );
        });
      return;
    }

    if (msg.type === "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      fetch(GEM_COMBINE_ALL_URL, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" }
      })
        .then(async (res) => {
          const text = await res.text();
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (_) {
            body = text;
          }
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        })
        .catch((err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_COMBINE_ALL_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: String(err)
            },
            "*"
          );
        });
      return;
    }

    if (msg.type === "RIFTSTREAM_GEM_SUPREME_EXECUTE") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      fetch(GEM_SUPREME_URL, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(msg.payload || {})
      })
        .then(async (res) => {
          const text = await res.text();
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (_) {
            body = text;
          }
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        })
        .catch((err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_GEM_SUPREME_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: String(err)
            },
            "*"
          );
        });
      return;
    }

    if (msg.type === "RIFTSTREAM_ENHANCE_PREVIEW") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      fetch(ENHANCE_PREVIEW_URL, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(msg.payload || {})
      })
        .then(async (res) => {
          const text = await res.text();
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (_) {
            body = text;
          }
          window.postMessage(
            {
              type: "RIFTSTREAM_ENHANCE_PREVIEW_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        })
        .catch((err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_ENHANCE_PREVIEW_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: String(err)
            },
            "*"
          );
        });
      return;
    }

    if (msg.type === "RIFTSTREAM_ENHANCE_EXECUTE") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      fetch(ENHANCE_EXECUTE_URL, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(msg.payload || {})
      })
        .then(async (res) => {
          const text = await res.text();
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (_) {
            body = text;
          }
          window.postMessage(
            {
              type: "RIFTSTREAM_ENHANCE_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        })
        .catch((err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_ENHANCE_EXECUTE_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: String(err)
            },
            "*"
          );
        });
      return;
    }

    if (msg.type === "RIFTSTREAM_MISSIONS_CLAIM") {
      if (typeof msg.epoch === "number" && msg.epoch !== currentEpoch) return;
      fetch(MISSIONS_CLAIM_URL, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(msg.payload || {})
      })
        .then(async (res) => {
          const text = await res.text();
          let body = null;
          try {
            body = text ? JSON.parse(text) : null;
          } catch (_) {
            body = text;
          }
          window.postMessage(
            {
              type: "RIFTSTREAM_MISSIONS_CLAIM_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: res.status,
              ok: res.ok,
              body
            },
            "*"
          );
        })
        .catch((err) => {
          window.postMessage(
            {
              type: "RIFTSTREAM_MISSIONS_CLAIM_RESULT",
              requestId: msg.requestId,
              epoch: msg.epoch,
              status: 0,
              ok: false,
              body: null,
              error: String(err)
            },
            "*"
          );
        });
    }
  });

  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = async function (...args) {
      const req = args[0];
      const url = typeof req === "string" ? req : req?.url || "";
      const method = (
        args[1]?.method ||
        (typeof req === "object" && req?.method) ||
        "GET"
      ).toUpperCase();

      const isSwitch = isSwitchUrl(url);
      const switchEpoch = isSwitch
        ? notifyCharacterSwitchStarted({ transport: "fetch", method, url })
        : currentEpoch;

      const res = await origFetch.apply(this, args);

      try {
        if (isSwitch && res.ok) {
          const clone = res.clone();
          clone
            .json()
            .then((data) => {
              emitCharacterPayload(data, "switch", switchEpoch);
            })
            .catch(() => {});
        } else if (isCharacterGetUrl(url) && method === "GET" && res.ok) {
          const clone = res.clone();
          clone
            .json()
            .then((data) => {
              emitCharacterPayload(data, "fetch", currentEpoch);
            })
            .catch(() => {});
        } else if (url.startsWith(MISSIONS_URL) && !url.includes("/claim") && method === "GET" && res.ok) {
          const clone = res.clone();
          clone
            .json()
            .then((data) => {
              window.postMessage(
                {
                  type: "RIFTSTREAM_MISSIONS_FETCHED",
                  source: "fetch",
                  epoch: currentEpoch,
                  payload: data
                },
                "*"
              );
            })
            .catch(() => {});
        }
      } catch (_) {}

      return res;
    };
  }

  const OrigXHR = window.XMLHttpRequest;
  if (typeof OrigXHR === "function") {
    const origOpen = OrigXHR.prototype.open;
    const origSend = OrigXHR.prototype.send;

    OrigXHR.prototype.open = function (method, url, ...rest) {
      this.__rsMethod = String(method || "GET").toUpperCase();
      this.__rsUrl = String(url || "");
      return origOpen.call(this, method, url, ...rest);
    };

    OrigXHR.prototype.send = function (body) {
      const isSwitch = isSwitchUrl(this.__rsUrl);
      const switchEpoch = isSwitch
        ? notifyCharacterSwitchStarted({ transport: "xhr", method: this.__rsMethod, url: this.__rsUrl })
        : currentEpoch;

      this.addEventListener("load", () => {
        try {
          if (this.status < 200 || this.status >= 300) return;
          if (isSwitch) {
            const parsed = this.responseText ? JSON.parse(this.responseText) : null;
            emitCharacterPayload(parsed, "switch", switchEpoch);
          } else if (isCharacterGetUrl(this.__rsUrl) && this.__rsMethod === "GET") {
            const parsed = this.responseText ? JSON.parse(this.responseText) : null;
            emitCharacterPayload(parsed, "xhr", currentEpoch);
          } else if (
            this.__rsUrl.startsWith(MISSIONS_URL) &&
            !this.__rsUrl.includes("/claim") &&
            this.__rsMethod === "GET"
          ) {
            const parsed = this.responseText ? JSON.parse(this.responseText) : null;
            window.postMessage(
              {
                type: "RIFTSTREAM_MISSIONS_FETCHED",
                source: "xhr",
                epoch: currentEpoch,
                payload: parsed
              },
              "*"
            );
          }
        } catch (_) {}
      });

      return origSend.call(this, body);
    };
  }
})();