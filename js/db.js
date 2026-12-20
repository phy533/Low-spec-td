/* ============================================================
   저사양 타워 디펜스 · 계정/TD 기록 클라이언트 (ALPHA v1.1.0)
   저사양 FPS 와 같은 Supabase 프로젝트(dnjgkkyntapevjbelfsz)의
   game_accounts · fps_login · fps_register 를 그대로 쓰고
   TD 기록은 td_profiles( td_profile / td_sync RPC )에 따로 저장한다.
   Supabase REST(RPC) 를 fetch 로만 부른다 — SDK 없음, 모바일에서 가볍게.
   여기 들어가는 키는 공개용 publishable(anon) 키뿐이야.
   ============================================================ */
(function () {
  'use strict';

  var URL_BASE = 'https://dnjgkkyntapevjbelfsz.supabase.co';
  var PUB_KEY = 'sb_publishable_eU92-4grcSarWXZ1D4fbOg_PYuQJyi8';
  var SKEY = 'lowtd_web_account';            /* TD 페이지 전용 세션 (FPS 세션과 분리 → TD 로그아웃이 FPS 에 영향 없음) */
  var FPS_KEY = 'lsfps_web_account';         /* 같은 origin(github.io)의 저사양 FPS 세션 */
  var LOGOUT_FLAG = 'lowtd_logged_out';      /* TD 에서 직접 로그아웃했으면 FPS 세션 자동 가져오기 안 함 */
  var TIMEOUT = 12000;

  var session = null;
  try {
    var raw = localStorage.getItem(SKEY);
    session = raw ? JSON.parse(raw) : null;
    if (!session || !session.username || !session.token) session = null;
  } catch (e) { session = null; }

  /* FPS 에 이미 로그인돼 있으면 같은 계정으로 TD 도 바로 시작 (기록은 TD 전용 테이블에 따로) */
  if (!session) {
    try {
      if (localStorage.getItem(LOGOUT_FLAG) !== '1') {
        var fpsRaw = localStorage.getItem(FPS_KEY);
        if (fpsRaw) {
          var fs = JSON.parse(fpsRaw);
          if (fs && fs.username && fs.token) {
            session = { username: String(fs.username), token: String(fs.token), display_name: String(fs.username), fromFps: true };
          }
        }
      }
    } catch (e) { session = null; }
  }

  function saveSession(s) {
    session = s || null;
    try {
      if (session) { localStorage.setItem(SKEY, JSON.stringify(session)); localStorage.removeItem(LOGOUT_FLAG); }
      else localStorage.removeItem(SKEY);
    } catch (e) {}
  }

  /* RPC 한 번 호출. 네트워크/서버 오류는 모두 {ok:false,error} 로 돌려준다. */
  function rpc(name, body, extra) {
    var ctrl = null, timer = null;
    try { ctrl = new AbortController(); } catch (e) {}
    var opts = {
      method: 'POST',
      headers: {
        'apikey': PUB_KEY,
        'Authorization': 'Bearer ' + PUB_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify(body || {})
    };
    if (extra && extra.keepalive) opts.keepalive = true;
    if (ctrl) {
      opts.signal = ctrl.signal;
      timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, (extra && extra.keepalive) ? 4000 : TIMEOUT);
    }
    return fetch(URL_BASE + '/rest/v1/rpc/' + name, opts)
      .then(function (r) {
        return r.text().then(function (txt) {
          var data = null;
          try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
          if (!r.ok) {
            var msg = (data && (data.message || data.error || data.hint)) || ('서버 오류 ' + r.status);
            return { ok: false, error: String(msg), status: r.status };
          }
          if (!data || typeof data !== 'object') return { ok: false, error: '서버 응답이 비어 있어요' };
          return data;
        });
      })
      .catch(function (err) {
        var offline = err && (err.name === 'AbortError' || err.name === 'TypeError');
        return { ok: false, error: offline ? '서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요' : '알 수 없는 오류예요' };
      })
      .then(function (res) {
        if (timer) clearTimeout(timer);
        return res;
      });
  }

  function clean(u) { return String(u || '').trim().toLowerCase(); }

  var DB = {
    url: URL_BASE,
    session: function () { return session; },
    signedIn: function () { return !!(session && session.username && session.token); },
    username: function () { return session ? session.username : ''; },
    displayName: function () { return session ? (session.display_name || session.username) : ''; },
    clear: function () { saveSession(null); },
    logout: function () {
      saveSession(null);
      try { localStorage.setItem(LOGOUT_FLAG, '1'); } catch (e) {}
    },

    /* FPS 와 같은 계정 테이블(game_accounts) — 기존 @denput · @putput · 친구 계정 그대로 로그인 */
    register: function (user, pass, nick) {
      var username = clean(user);
      return rpc('fps_register', {
        p_username: username,
        p_password: String(pass || ''),
        p_display_name: nick ? String(nick).slice(0, 12) : null,
        p_init_state: {} /* TD 기록은 td_profiles 에만 따로 저장(로컬 진행상황 업로드 없음) */
      }).then(function (res) {
        if (res && res.ok && res.token) {
          var nm = (res.profile && res.profile.username) || username;
          saveSession({ username: nm, token: res.token, display_name: (res.profile && res.profile.display_name) || nick || nm });
        }
        return res;
      });
    },

    login: function (user, pass) {
      var username = clean(user);
      return rpc('fps_login', { p_username: username, p_password: String(pass || '') })
        .then(function (res) {
          if (res && res.ok && res.token) {
            var nm = (res.profile && res.profile.username) || username;
            saveSession({ username: nm, token: res.token, display_name: (res.profile && res.profile.display_name) || nm });
          }
          return res;
        });
    },

    /* TD 전용 기록 조회 */
    profile: function () {
      if (!session) return Promise.resolve({ ok: false, error: '로그인하지 않았어요', needLogin: true });
      return rpc('td_profile', { p_username: session.username, p_token: session.token }).then(function (res) {
        if (res && res.needLogin) saveSession(null);
        else if (res && res.ok && res.display_name && session) {
          session.display_name = res.display_name;
          try { localStorage.setItem(SKEY, JSON.stringify(session)); } catch (e) {}
        }
        return res;
      });
    },

    /* TD 전용 기록 동기화 — 서버가 greatest() 로 병합해서 더 큰 값만 남긴다 */
    sync: function (stats) {
      if (!session) return Promise.resolve({ ok: false, error: '로그인하지 않았어요', needLogin: true });
      stats = stats || {};
      function n(v, max) { v = Math.floor(Number(v) || 0); if (v < 0) v = 0; return v > max ? max : v; }
      return rpc('td_sync', {
        p_username: session.username,
        p_token: session.token,
        p_best_wave: n(stats.best_wave, 1000000),
        p_best_score: n(stats.best_score, 1000000000),
        p_wins: n(stats.wins, 100000000),
        p_games: n(stats.games, 100000000),
        p_total_kills: n(stats.total_kills, 100000000)
      }).then(function (res) {
        if (res && res.needLogin) {
          saveSession(null);
          try { localStorage.setItem(LOGOUT_FLAG, '1'); } catch (e) {}
        }
        return res;
      });
    }
  };

  window.TDDB = DB;
})();
