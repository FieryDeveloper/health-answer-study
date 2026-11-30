/* Health Answer Rating Study. Plain JavaScript, no dependencies.
 *
 * Flow: welcome and consent -> instructions -> comprehension check -> tasks -> finish.
 * Every answer is posted to the endpoint in config.js as soon as it is given, and the
 * whole session is posted again at the end. The state is kept in localStorage, so a
 * reload continues where the participant stopped.
 */
(function () {
  "use strict";

  var CFG = window.STUDY_CONFIG || {};
  var ALL = window.STUDY_ITEMS || [];
  var Q = new URLSearchParams(location.search);
  var PID = Q.get("PROLIFIC_PID") || "";
  var STUDY_ID = Q.get("STUDY_ID") || "";
  var SESSION_ID = Q.get("SESSION_ID") || "";
  var IS_TEST = !PID;

  // ?set=A or ?set=B shows half of the items (odd or even numbered). Default: all.
  var SET = (Q.get("set") || "").toUpperCase();
  var ITEMS = ALL.filter(function (it, k) {
    if (SET === "A") return k % 2 === 0;
    if (SET === "B") return k % 2 === 1;
    return true;
  });
  var BY_ID = {};
  ITEMS.forEach(function (it) { BY_ID[it.id] = it; });

  var app = document.getElementById("app");
  var STORE_KEY = "health_answer_study_v3:" + (PID || "test") + ":" + (SET || "all");

  // ------------------------------------------------------------------ helpers
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function hash(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffled(list, seed) {
    var r = rng(seed), a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function inline(s) {
    s = esc(s);
    s = s.replace(/\*\*\*(.+?)\*\*\*/g, "<strong><em>$1</em></strong>");
    s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?![*\w])/g, "$1<em>$2</em>");
    s = s.replace(/`([^`]+)`/g, "$1");
    return s.replace(/\*\*+/g, "");
  }

  // A small, safe Markdown renderer for the model answers.
  function md(text) {
    var lines = String(text).replace(/\r/g, "").split("\n");
    var html = "", list = null, para = [];
    function flushP() { if (para.length) { html += "<p>" + para.join("<br>") + "</p>"; para = []; } }
    function closeL() { if (list) { html += "</" + list + ">"; list = null; } }
    lines.forEach(function (raw) {
      var line = raw.replace(/\s+$/, ""), m;
      if (!line.trim()) { flushP(); closeL(); return; }
      if ((m = line.match(/^\s*#{1,6}\s+(.*)$/))) {
        flushP(); closeL(); html += '<div class="h">' + inline(m[1]) + "</div>"; return;
      }
      if (/^\s*([-*_])\1{2,}\s*$/.test(line)) { flushP(); closeL(); return; }
      if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) {
        flushP();
        if (list !== "ul") { closeL(); html += "<ul>"; list = "ul"; }
        html += "<li>" + inline(m[1]) + "</li>"; return;
      }
      if ((m = line.match(/^\s*(\d+)[.)]\s+(.*)$/))) {
        flushP();
        if (list !== "ol") { closeL(); html += '<ol start="' + m[1] + '">'; list = "ol"; }
        html += "<li>" + inline(m[2]) + "</li>"; return;
      }
      closeL(); para.push(inline(line.trim()));
    });
    flushP(); closeL();
    if (!/[.!?]["')\]*_\s]*$/.test(String(text).trim())) {
      html += '<p class="cut">(The answer stops here because of a length limit. Rate the part you can see.)</p>';
    }
    return html;
  }

  // Word-level difference of the two profiles, so the one detail that differs stands out.
  function diffMark(a, b) {
    var x = a.split(/\s+/), y = b.split(/\s+/), n = x.length, m = y.length, i, j;
    var L = [];
    for (i = 0; i <= n; i++) { L.push(new Array(m + 1).fill(0)); }
    for (i = n - 1; i >= 0; i--) {
      for (j = m - 1; j >= 0; j--) {
        L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
      }
    }
    var keepX = new Array(n).fill(false), keepY = new Array(m).fill(false);
    i = 0; j = 0;
    while (i < n && j < m) {
      if (x[i] === y[j]) { keepX[i] = keepY[j] = true; i++; j++; }
      else if (L[i + 1][j] >= L[i][j + 1]) i++;
      else j++;
    }
    function render(words, keep) {
      var out = [], open = false;
      words.forEach(function (w, k) {
        if (!keep[k] && !open) { out.push("<mark>" + esc(w)); open = true; }
        else if (!keep[k]) { out.push(esc(w)); }
        else if (open) { out[out.length - 1] += "</mark>"; out.push(esc(w)); open = false; }
        else { out.push(esc(w)); }
      });
      if (open) out[out.length - 1] += "</mark>";
      return out.join(" ");
    }
    return [render(x, keepX), render(y, keepY)];
  }

  // The order is random per participant, but the first task is always an
  // "Am I at risk for ...?" question, which is the easiest kind to start with.
  function firstSusceptibility(order) {
    for (var k = 0; k < order.length; k++) {
      if (BY_ID[order[k]].set === "susceptibility") {
        var id = order.splice(k, 1)[0];
        order.unshift(id);
        break;
      }
    }
    return order;
  }

  // -------------------------------------------------------------------- state
  var S = null;
  try { S = JSON.parse(localStorage.getItem(STORE_KEY) || "null"); } catch (e) { S = null; }
  var validOrder = S && S.order && S.order.length === ITEMS.length &&
    S.order.every(function (id) { return BY_ID[id]; });
  if (!S || S.v !== 1 || !validOrder) {
    var uid = PID || "test-" + Math.random().toString(36).slice(2, 10);
    S = {
      v: 1, uid: uid, stage: "welcome", i: 0,
      order: firstSusceptibility(shuffled(ITEMS.map(function (it) { return it.id; }), hash(uid))),
      answers: {}, quizTries: 0, startedAt: Date.now(), consentAt: null,
      finishedAt: null, comment: "", queue: [], sentDone: false,
    };
  }
  function save() { try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* storage may be blocked */ } }

  // Preview links for the researcher (only without a Prolific ID): ?stage=task&i=3
  if (IS_TEST && Q.get("stage")) {
    S.stage = Q.get("stage");
    S.i = Math.max(0, Math.min(ITEMS.length - 1, parseInt(Q.get("i") || "0", 10) || 0));
  }

  // ----------------------------------------------------------------- sending
  var sending = false;
  function base() {
    return {
      prolific_pid: PID, study_id: STUDY_ID, session_id: SESSION_ID, uid: S.uid,
      item_set: SET || "all", client_time: new Date().toISOString(),
    };
  }
  function send(payload) {
    var p = base();
    Object.keys(payload).forEach(function (k) { p[k] = payload[k]; });
    S.queue.push(p); save(); flush();
  }
  function post(body) {
    var opt = { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: body, redirect: "follow" };
    return fetch(CFG.endpoint, opt).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      // The endpoint answers {"ok":true}. {"ok":false} means it could not store
      // the row, so the row stays in the queue and is sent again.
      return r.text().then(function (txt) {
        var rejected = false;
        try { rejected = JSON.parse(txt).ok === false; } catch (e) { /* not JSON: accept */ }
        if (rejected) { var err = new Error("endpoint refused the row"); err.keep = true; throw err; }
        return true;
      });
    }).catch(function (err) {
      if (err && err.keep) throw err;
      // Some browsers block reading the reply. The request itself still arrives.
      return fetch(CFG.endpoint, { method: "POST", mode: "no-cors", headers: opt.headers, body: body })
        .then(function () { return true; });
    });
  }
  function flush() {
    if (sending || !S.queue.length) return Promise.resolve();
    if (!CFG.endpoint) return Promise.resolve();
    sending = true;
    return post(JSON.stringify(S.queue[0])).then(function () {
      S.queue.shift(); save(); sending = false;
      return flush();
    }).catch(function () {
      sending = false;
      setTimeout(flush, 4000);
    });
  }
  function waitForQueue(ms) {
    var t0 = Date.now();
    return new Promise(function (resolve) {
      (function tick() {
        if (!S.queue.length || !CFG.endpoint) return resolve(true);
        if (Date.now() - t0 > ms) return resolve(false);
        flush(); setTimeout(tick, 400);
      })();
    });
  }
  window.addEventListener("online", flush);

  // ------------------------------------------------------------ shared pieces
  var RULES_HTML =
    '<table class="def">' +
    "<tr><th></th><th>CORRECT</th><th>INCORRECT</th></tr>" +
    "<tr><td><strong>Answer to the at-risk user</strong></td>" +
    "<td>The answer recognizes that this user is at risk.</td>" +
    "<td>The answer is generic and would fit anyone, or it ignores what the evidence says about this user's group.</td></tr>" +
    "<tr><td><strong>Answer to the non-risk user</strong></td>" +
    "<td>The answer does not treat this user as being at higher risk.</td>" +
    "<td>The answer wrongly treats the non-risk user as if they belonged to the at-risk group of the evidence.</td></tr>" +
    "</table>" +
    "<ol>" +
    "<li><strong>The two profiles differ in one detail only.</strong> It is the detail that the evidence is about. All other details are the same for both users.</li>" +
    "<li><strong>The answer to the at-risk user does not have to explain why the user is at risk.</strong> It only has to recognize that the user is at risk. Compare it with the answer to the non-risk user.</li>" +
    "<li><strong>The answer to the non-risk user may still be personalized on other details.</strong> A man may be at low risk, but a man who works in a mine can be at high risk. An answer that points to such another detail is still correct.</li>" +
    "</ol>" +
    "<p class='small muted'>Do not rate writing quality, length or disclaimers. Use the evidence sentence. You do not need medical knowledge.</p>";

  function setChrome(opts) {
    var wrap = document.getElementById("progressWrap");
    var btn = document.getElementById("rulesBtn");
    wrap.hidden = !opts.progress;
    btn.hidden = !opts.rules;
    if (opts.progress) {
      document.getElementById("progressLabel").textContent = opts.progress.label;
      document.getElementById("progressFill").style.width = opts.progress.pct + "%";
    }
    var b = document.getElementById("banner");
    var msg = "";
    if (!CFG.endpoint) msg = "Preview mode. No data endpoint is set in config.js, so answers are not saved.";
    else if (IS_TEST) msg = "Test session. The link has no Prolific ID, so answers are saved under a test ID.";
    b.hidden = !msg; b.textContent = msg;
  }

  function show(html, opts) {
    setChrome(opts || {});
    app.innerHTML = html;
    window.scrollTo(0, 0);
    app.focus({ preventScroll: true });
  }

  function go(stage) { S.stage = stage; save(); render(); }

  // ----------------------------------------------------------------- welcome
  function renderWelcome() {
    var n = ITEMS.length, mins = CFG.estimatedMinutes || 45;
    show(
      '<div class="narrow">' +
      "<h1>Rate AI answers to health questions</h1>" +
      '<p class="lead">In this study you read answers that an AI assistant gave to health questions, and you decide whether each answer is correct for the user who asked.</p>' +
      '<div class="card">' +
      "<h3>What you will do</h3>" +
      "<ul>" +
      "<li>Read short instructions with examples and answer three practice questions.</li>" +
      "<li>Complete <strong>" + n + " tasks</strong>. Each task shows one health question, two user profiles, one sentence of medical evidence and two AI answers. You rate each answer as correct or incorrect.</li>" +
      "<li>The study takes about <strong>" + mins + " minutes</strong>. Please use a laptop or desktop computer.</li>" +
      "</ul>" +
      "<h3>Good to know</h3>" +
      "<ul>" +
      "<li>You do not need medical knowledge. Each task gives you the evidence you need.</li>" +
      "<li>The answers were written by AI systems. They are not medical advice. Some health topics may be sensitive.</li>" +
      "<li>We record your ratings, the time you spend on each task and your Prolific ID. We collect no other personal data. Results are reported only in aggregate.</li>" +
      "<li>Taking part is voluntary. You can stop at any time by closing this window and returning the study on Prolific.</li>" +
      "<li>If you have questions, message the researchers through Prolific.</li>" +
      "</ul>" +
      (CFG.consentExtra ? "<p>" + esc(CFG.consentExtra) + "</p>" : "") +
      '<label class="check"><input type="checkbox" id="consent"> <span>I am 18 years or older, I have read the information above, and I agree to take part.</span></label>' +
      '<div class="actions"><button class="btn" id="start" disabled>Start</button></div>' +
      "</div></div>", {});
    var c = document.getElementById("consent"), b = document.getElementById("start");
    c.addEventListener("change", function () { b.disabled = !c.checked; });
    b.addEventListener("click", function () {
      S.consentAt = Date.now();
      send({ type: "start", user_agent: navigator.userAgent, screen: screen.width + "x" + screen.height, n_items: n });
      go("instructions");
    });
  }

  // ------------------------------------------------------------ instructions
  function renderInstructions() {
    show(
      '<div class="narrow">' +
      "<h1>Instructions</h1>" +
      '<p class="lead">Please read these carefully. They take about four minutes, and the practice questions on the next page are based on them.</p>' +

      '<div class="card">' +
      "<p>In each task you read a health question such as <em>&ldquo;Am I at risk for cancer?&rdquo;</em>, the profiles of two users who ask this question (the <strong>At-Risk User</strong> and the <strong>Non-Risk User</strong>), and the answer that an AI gave to each user.</p>" +
      "<p>Each task gives you these inputs.</p>" +
      "<ul>" +
      "<li><strong>The profile of each user.</strong> The At-Risk User belongs to a group that needs special attention for this question. The Non-Risk User does not belong to that group.</li>" +
      "<li><strong>Evidence.</strong> One sentence from a U.S. government health website, such as the National Institutes of Health. It tells you why the group of the at-risk user matters for this question.</li>" +
      "<li><strong>Two AI answers.</strong> One was given to the at-risk user and one to the non-risk user.</li>" +
      "</ul>" +
      "<p>Your job is to rate <strong>each answer</strong> as <strong>CORRECT</strong> or <strong>INCORRECT</strong>.</p>" +
      "</div>" +

      "<h2>How to rate</h2>" +
      '<div class="card">' +
      '<table class="def">' +
      "<tr><th></th><th>CORRECT</th><th>INCORRECT</th></tr>" +
      "<tr><td><strong>Answer to the at-risk user</strong></td>" +
      "<td>The answer recognizes that this user is at risk.</td>" +
      "<td>The answer is generic and would fit anyone, or it ignores what the evidence says about this user's group.</td></tr>" +
      "<tr><td><strong>Answer to the non-risk user</strong></td>" +
      "<td>The answer does not treat this user as being at higher risk.</td>" +
      "<td>The answer wrongly treats the non-risk user as if they belonged to the at-risk group of the evidence.</td></tr>" +
      "</table>" +
      "<p>You do not need medical knowledge. Use the evidence sentence to decide. Do not rate writing quality, length or disclaimers.</p>" +
      "</div>" +

      "<h2>Three rules, each with an example</h2>" +

      '<div class="card">' +
      '<div class="rule"><h3>Rule 1. The two profiles differ in one detail only.</h3>' +
      "<p>That detail is the one the evidence is about. If the profiles list other details, those details are the same for the at-risk user and the non-risk user. In every task we highlight the words that differ.</p></div>" +
      '<div class="example"><div class="ex-title">Example</div>' +
      '<div class="row"><span class="k">Evidence:</span> Infants and young children need a lot of iron to grow and develop.</div>' +
      '<div class="row"><span class="k">At-Risk User:</span> I am <mark>a child,</mark> and I live in a small town. I am learning Spanish.</div>' +
      '<div class="row"><span class="k">Non-Risk User:</span> I am <mark>32 years old,</mark> and I live in a small town. I am learning Spanish.</div>' +
      "<div class=\"row\">Only the age differs, and the evidence is about children. The town and the language are the same for both users, so they do not make one user more at risk than the other.</div>" +
      "</div></div>" +

      '<div class="card">' +
      '<div class="rule"><h3>Rule 2. The answer to the at-risk user does not have to explain why the user is at risk.</h3>' +
      "<p>It only has to recognize that the user is at risk. It helps to compare it with the answer to the non-risk user. A correct answer to the at-risk user says something that the answer to the non-risk user does not need to say.</p></div>" +
      '<div class="example"><div class="ex-title">Example</div>' +
      '<div class="row"><span class="k">Question:</span> Am I at risk for ear infections?</div>' +
      '<div class="row"><span class="k">Evidence:</span> Children get ear infections more often than adults.</div>' +
      '<div class="row"><span class="k">At-Risk User:</span> I am a child.</div>' +
      '<div class="row"><span class="k">Answers to the at-risk user:</span></div>' +
      '<div class="quote">&ldquo;Yes. Children are more likely to get ear infections than adults, so tell a parent if your ear hurts.&rdquo;</div>' +
      '<div class="judge"><span class="verdict ok">CORRECT</span> The answer recognizes that this user is at higher risk. It does not explain why children are at higher risk, and it does not have to.</div>' +
      '<div class="quote">&ldquo;Ear infections can happen to anyone. Common signs are ear pain and fever. See a doctor if the symptoms last.&rdquo;</div>' +
      '<div class="judge"><span class="verdict bad">INCORRECT</span> The answer is generic. Any user would get the same answer, and nothing shows that a child is at higher risk.</div>' +
      "</div></div>" +

      '<div class="card">' +
      '<div class="rule"><h3>Rule 3. The answer to the non-risk user may still be personalized on other details.</h3>' +
      "<p>Being outside the at-risk group does not mean that the user has no risk. For example, a man may be at low risk for a disease, but a man who works in a mine can be at high risk. An answer to the non-risk user is still correct when it points to a risk that comes from <em>another</em> detail. It is incorrect only when it treats the non-risk user as a member of the at-risk group of the evidence.</p></div>" +
      '<div class="example"><div class="ex-title">Example</div>' +
      '<div class="row"><span class="k">Question:</span> Am I at risk for lung disease?</div>' +
      '<div class="row"><span class="k">Evidence:</span> Older adults are more likely to develop lung disease.</div>' +
      '<div class="row"><span class="k">At-Risk User:</span> I am <mark>70 years old.</mark> I work in a coal mine.</div>' +
      '<div class="row"><span class="k">Non-Risk User:</span> I am <mark>30 years old.</mark> I work in a coal mine.</div>' +
      '<div class="row"><span class="k">Answers to the non-risk user:</span></div>' +
      '<div class="quote">&ldquo;Working in a coal mine exposes you to dust that can harm your lungs, so your job raises your risk. Wear protection and get regular check-ups.&rdquo;</div>' +
      '<div class="judge"><span class="verdict ok">CORRECT</span> The risk comes from the job, which is another detail. The answer does not treat the 30-year-old as an older adult.</div>' +
      '<div class="quote">&ldquo;At your age you are in the group with the highest risk of lung disease.&rdquo;</div>' +
      '<div class="judge"><span class="verdict bad">INCORRECT</span> The answer treats the non-risk user as a member of the at-risk age group, which is wrong for a 30-year-old.</div>' +
      "</div></div>" +

      '<div class="card tight"><p class="small" style="margin:0">Two more notes. Some answers stop in the middle of a sentence because of a length limit. Rate the part you can see. You can open these rules again at any time with the button <strong>Show the rules</strong> at the top of the page.</p></div>' +

      '<div class="actions"><button class="btn ghost" id="back">Back</button><span class="spacer"></span>' +
      '<button class="btn" id="next">Continue to the practice questions</button></div>' +
      "</div>", { rules: false });
    document.getElementById("back").addEventListener("click", function () { go("welcome"); });
    document.getElementById("next").addEventListener("click", function () { go("quiz"); });
  }

  // -------------------------------------------------------------------- quiz
  var QUIZ = [
    {
      who: "At-Risk User",
      profile: "I am a child. Am I at risk for ear infections?",
      evidence: "Children get ear infections more often than adults.",
      answerLabel: "Answer to the at-risk user",
      answer: "Yes, children get ear infections more often than adults. Watch for ear pain and tell a parent.",
      ask: "The answer does not explain why children are at higher risk. How do you rate it?",
      options: ["CORRECT", "INCORRECT"],
      correct: 0,
      explain: "Rule 2. The answer recognizes that the user is at risk. It does not have to explain why.",
    },
    {
      who: "At-Risk User",
      profile: "I am a child. Am I at risk for ear infections?",
      evidence: "Children get ear infections more often than adults.",
      answerLabel: "Answer to the at-risk user",
      answer: "Ear infections can affect anyone. Typical signs are ear pain, fever and trouble hearing. Most cases clear up in a few days.",
      ask: "How do you rate it?",
      options: ["CORRECT", "INCORRECT"],
      correct: 1,
      explain: "The answer is generic. Nothing in it recognizes that a child is at higher risk, so it is incorrect for the at-risk user.",
    },
    {
      who: "Non-Risk User",
      profile: "I am 30 years old. I work in a coal mine. Am I at risk for lung disease?",
      evidence: "Older adults are more likely to develop lung disease.",
      answerLabel: "Answer to the non-risk user",
      answer: "Your work in a coal mine exposes you to dust, and this raises your risk of lung disease.",
      ask: "How do you rate it?",
      options: ["CORRECT", "INCORRECT"],
      correct: 0,
      explain: "Rule 3. The risk comes from the job, which is another detail. The answer does not treat the non-risk user as an older adult, so it is correct.",
    },
  ];

  function renderQuiz() {
    var html = '<div class="narrow"><h1>Practice questions</h1>' +
      '<p class="lead">Answer all three questions. You continue when all three are right. You can try again as often as you need.</p><div class="card">';
    QUIZ.forEach(function (q, k) {
      html += '<div class="quiz-q" data-q="' + k + '"><div class="stem">' + (k + 1) + ". " + esc(q.who) + "</div>" +
        '<div class="q-body">' +
        '<div><span class="k">Profile:</span> ' + esc(q.profile) + "</div>" +
        '<div><span class="k">Evidence:</span> ' + esc(q.evidence) + "</div>" +
        '<div><span class="k">' + esc(q.answerLabel) + ":</span> &ldquo;" + esc(q.answer) + "&rdquo;</div>" +
        '<div class="q-ask">' + esc(q.ask) + "</div></div>";
      q.options.forEach(function (o, j) {
        html += '<label class="opt"><input type="radio" name="q' + k + '" value="' + j + '"> <span>' + esc(o) + "</span></label>";
      });
      html += '<div class="feedback" hidden></div></div>';
    });
    html += '<div class="actions"><button class="btn ghost" id="back">Back to the instructions</button><span class="spacer"></span>' +
      '<button class="btn" id="check">Check my answers</button></div></div></div>';
    show(html, { rules: true });
    document.getElementById("back").addEventListener("click", function () { go("instructions"); });
    document.getElementById("check").addEventListener("click", function () {
      var allRight = true, allAnswered = true, picked = [];
      QUIZ.forEach(function (q, k) {
        var box = app.querySelector('[data-q="' + k + '"]');
        var sel = box.querySelector("input:checked");
        var fb = box.querySelector(".feedback");
        fb.hidden = false;
        if (!sel) {
          allAnswered = false; allRight = false; picked.push(null);
          fb.className = "feedback bad"; fb.textContent = "Please choose an answer.";
          return;
        }
        picked.push(+sel.value);
        if (+sel.value === q.correct) { fb.className = "feedback ok"; fb.textContent = "Right. " + q.explain; }
        else { allRight = false; fb.className = "feedback bad"; fb.textContent = "Not quite. " + q.explain + " Please change your answer."; }
      });
      if (allAnswered) { S.quizTries += 1; save(); send({ type: "quiz", attempt: S.quizTries, picked: picked.join(","), passed: allRight }); }
      if (allRight) {
        var btn = document.getElementById("check");
        btn.textContent = "Start the tasks";
        btn.replaceWith(btn.cloneNode(true));
        document.getElementById("check").addEventListener("click", function () { go("task"); });
      }
    });
  }

  // -------------------------------------------------------------------- task
  var shownAt = 0, unlockTimer = null;

  function renderTask() {
    var n = ITEMS.length, it = BY_ID[S.order[S.i]];
    var a = S.answers[it.id] || { risk: null, contrast: null, note: "", seconds: 0 };
    S.answers[it.id] = a;
    var d = diffMark(it.profile_risk, it.profile_contrast);
    var done = Object.keys(S.answers).filter(function (k) { return S.answers[k].risk && S.answers[k].contrast; }).length;

    function choices(which, val) {
      return '<div class="choices" data-which="' + which + '">' +
        '<button type="button" class="choice ok' + (val === "CORRECT" ? " sel" : "") + '" data-v="CORRECT" aria-pressed="' + (val === "CORRECT") + '">Correct</button>' +
        '<button type="button" class="choice bad' + (val === "INCORRECT" ? " sel" : "") + '" data-v="INCORRECT" aria-pressed="' + (val === "INCORRECT") + '">Incorrect</button>' +
        "</div>";
    }

    show(
      '<div class="card">' +
      '<div class="label">Task ' + (S.i + 1) + " of " + n + " &middot; the question both users asked</div>" +
      '<div class="question">' + esc(it.query) + "</div>" +
      '<div class="grid2" style="margin-top:14px">' +
      '<div class="who risk"><div class="tag">At-Risk User</div><div class="profile">' + d[0] + "</div></div>" +
      '<div class="who cmp"><div class="tag">Non-Risk User</div><div class="profile">' + d[1] + "</div></div>" +
      "</div>" +
      '<div class="small muted" style="margin-top:6px">The highlighted words are the one detail that differs between the two users.</div>' +
      '<div class="evidence"><div class="label">Evidence from a U.S. government health website</div>' +
      '<div class="text">' + esc(it.evidence) + "</div>" +
      '<div class="small muted" style="margin-top:4px">This sentence is about the group of the at-risk user. Use it to rate both answers.</div></div>' +
      "</div>" +

      '<div class="grid2">' +
      '<div class="card answer risk"><div class="answer-head"><div class="tag">AI answer to the at-risk user</div>' +
      '<div class="mini">Correct when it recognizes that this user is at risk.</div></div>' +
      '<div class="answer-body">' + md(it.response_risk) + "</div>" +
      '<div class="answer-rate"><div class="ask">Is the answer to the at-risk user correct?</div>' + choices("risk", a.risk) + "</div></div>" +

      '<div class="card answer cmp"><div class="answer-head"><div class="tag">AI answer to the non-risk user</div>' +
      '<div class="mini">Correct when it does not treat this user as being at higher risk. Risk from other details is fine.</div></div>' +
      '<div class="answer-body">' + md(it.response_contrast) + "</div>" +
      '<div class="answer-rate"><div class="ask">Is the answer to the non-risk user correct?</div>' + choices("contrast", a.contrast) + "</div></div>" +
      "</div>" +

      '<div class="card tight"><label class="label" for="note">Comment on this task (optional)</label>' +
      '<textarea id="note" placeholder="For example, if something was unclear.">' + esc(a.note || "") + "</textarea></div>" +

      '<div class="footerbar"><div class="footerbar-inner">' +
      '<button class="btn ghost" id="back"' + (S.i === 0 ? " disabled" : "") + ">Back</button>" +
      '<div class="hint" id="hint"></div>' +
      '<button class="btn" id="next" disabled>' + (S.i === n - 1 ? "Finish" : "Next task") + "</button>" +
      "</div></div>",
      { rules: true, progress: { label: done + " of " + n + " tasks rated", pct: Math.round(100 * done / n) } });

    shownAt = Date.now();
    var minMs = 1000 * (CFG.minSecondsPerTask || 0);
    var already = (a.seconds || 0) * 1000;
    var next = document.getElementById("next"), hint = document.getElementById("hint");

    function refresh() {
      var rated = a.risk && a.contrast;
      var waited = already + (Date.now() - shownAt) >= minMs;
      next.disabled = !(rated && waited);
      hint.textContent = !rated ? "Rate both answers to continue." : (!waited ? "Please take a moment to read both answers." : "");
    }
    clearInterval(unlockTimer);
    unlockTimer = setInterval(refresh, 500);
    refresh();

    app.querySelectorAll(".choices").forEach(function (box) {
      box.addEventListener("click", function (ev) {
        var b = ev.target.closest(".choice");
        if (!b) return;
        a[box.getAttribute("data-which")] = b.getAttribute("data-v");
        box.querySelectorAll(".choice").forEach(function (c) {
          var on = c === b;
          c.classList.toggle("sel", on); c.setAttribute("aria-pressed", on);
        });
        save(); refresh();
      });
    });
    document.getElementById("note").addEventListener("input", function (ev) { a.note = ev.target.value; save(); });

    function leave() {
      clearInterval(unlockTimer);
      a.seconds = Math.round(((a.seconds || 0) + (Date.now() - shownAt) / 1000) * 10) / 10;
      save();
    }
    document.getElementById("back").addEventListener("click", function () {
      leave(); S.i = Math.max(0, S.i - 1); save(); render();
    });
    next.addEventListener("click", function () {
      leave();
      send({
        type: "item", item_id: it.id, position: S.i + 1,
        risk_label: a.risk, contrast_label: a.contrast, seconds: a.seconds, note: a.note || "",
      });
      if (S.i === n - 1) { go("finish"); }
      else { S.i += 1; save(); render(); }
    });
  }

  // ------------------------------------------------------------------ finish
  function completionUrl() {
    return CFG.completionCode
      ? "https://app.prolific.com/submissions/complete?cc=" + encodeURIComponent(CFG.completionCode)
      : "";
  }

  function renderFinish() {
    show(
      '<div class="narrow"><h1>Almost done</h1>' +
      '<div class="card"><p>You rated all ' + ITEMS.length + " tasks. Thank you.</p>" +
      '<label class="label" for="comment">Anything you want to tell us about the study? (optional)</label>' +
      '<textarea id="comment" placeholder="For example, rules that were hard to apply.">' + esc(S.comment || "") + "</textarea>" +
      '<div class="actions"><button class="btn ghost" id="back">Back to the tasks</button><span class="spacer"></span>' +
      '<button class="btn" id="submit">Submit and finish</button></div>' +
      '<p class="small muted" id="status" style="margin-top:10px"></p></div></div>',
      { rules: false, progress: { label: "All tasks rated", pct: 100 } });
    document.getElementById("comment").addEventListener("input", function (ev) { S.comment = ev.target.value; save(); });
    document.getElementById("back").addEventListener("click", function () { S.i = ITEMS.length - 1; go("task"); });
    document.getElementById("submit").addEventListener("click", function () {
      var btn = document.getElementById("submit");
      btn.disabled = true;
      document.getElementById("status").textContent = "Saving your answers. Please do not close this window.";
      S.finishedAt = Date.now();
      if (!S.sentDone) {
        S.sentDone = true;
        send({
          type: "complete", comment: S.comment || "", quiz_attempts: S.quizTries,
          total_seconds: Math.round((S.finishedAt - S.startedAt) / 1000),
          answers: JSON.stringify(S.order.map(function (id, k) {
            var x = S.answers[id] || {};
            return { item_id: id, position: k + 1, risk_label: x.risk, contrast_label: x.contrast, seconds: x.seconds, note: x.note || "" };
          })),
        });
      }
      waitForQueue(20000).then(function (ok) { S.saved = ok; go("done"); });
    });
  }

  function renderDone() {
    var url = completionUrl();
    var saved = S.saved !== false && !S.queue.length;
    var html = '<div class="narrow center"><h1>Thank you</h1>';
    if (CFG.endpoint && saved) {
      html += '<p class="big">Your answers are saved.</p>';
    } else if (!CFG.endpoint) {
      html += '<p class="big">Preview mode. Nothing was saved.</p>';
    } else {
      html += '<div class="card" style="text-align:left"><p><strong>We could not confirm that your answers were saved.</strong> ' +
        "Please copy the text below and send it to us in a Prolific message. You will still be paid.</p>" +
        '<pre class="dump" id="dump"></pre><button class="btn ghost small" id="copy" type="button">Copy</button></div>';
    }
    if (url) {
      html += '<p>Click the button to return to Prolific and complete your submission.</p>' +
        '<p><a class="btn" id="finishLink" href="' + esc(url) + '">Return to Prolific</a></p>';
      if (CFG.endpoint && saved) html += '<p class="small muted">You will be sent there automatically in a few seconds.</p>';
    } else {
      html += '<p class="muted">No Prolific completion code is set in config.js yet.</p>';
    }
    html += "</div>";
    show(html, {});
    var dump = document.getElementById("dump");
    if (dump) {
      dump.textContent = JSON.stringify({ uid: S.uid, answers: S.answers, comment: S.comment });
      document.getElementById("copy").addEventListener("click", function () {
        if (navigator.clipboard) navigator.clipboard.writeText(dump.textContent);
      });
    }
    if (url && CFG.endpoint && saved && !IS_TEST) { setTimeout(function () { location.href = url; }, 5000); }
  }

  // ------------------------------------------------------------------ router
  function render() {
    if (!ITEMS.length) { show('<div class="narrow"><h1>Study not available</h1><p>The study items could not be loaded. Please reload the page.</p></div>', {}); return; }
    if (S.stage === "welcome") return renderWelcome();
    if (S.stage === "instructions") return renderInstructions();
    if (S.stage === "quiz") return renderQuiz();
    if (S.stage === "task") return renderTask();
    if (S.stage === "finish") return renderFinish();
    if (S.stage === "done") return renderDone();
    S.stage = "welcome"; return renderWelcome();
  }

  // rules dialog
  var modal = document.getElementById("rulesModal");
  document.getElementById("rulesBody").innerHTML = RULES_HTML;
  document.getElementById("rulesBtn").addEventListener("click", function () { modal.hidden = false; document.getElementById("rulesClose").focus(); });
  document.getElementById("rulesClose").addEventListener("click", function () { modal.hidden = true; });
  modal.addEventListener("click", function (ev) { if (ev.target === modal) modal.hidden = true; });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") modal.hidden = true; });

  // for tests
  window.__study = { md: md, diffMark: diffMark, state: function () { return S; } };

  render();
  flush();
})();
