(function () {
  "use strict"
  var B = document.body.dataset
  var API = B.api
  var COUNTY = B.county
  var KEY = "vsb_" + COUNTY + "_session"
  var ZIPS = (B.zips || "").split(" ").filter(Boolean)
  var $ = function (s) { return document.querySelector(s) }

  // ---------- pixel + utm
  function pixel(id) {
    if (!id || window.fbq) return
    var f = window.fbq = function () { f.callMethod ? f.callMethod.apply(f, arguments) : f.queue.push(arguments) }
    if (!window._fbq) window._fbq = f
    f.push = f; f.loaded = true; f.version = "2.0"; f.queue = []
    var s = document.createElement("script"); s.async = true; s.src = "https://connect.facebook.net/en_US/fbevents.js"
    document.head.appendChild(s)
    window.fbq("init", id); window.fbq("track", "PageView")
  }
  function track(name, params, custom) {
    params = Object.assign({ content_category: "vsb-" + COUNTY + "-newsletter" }, params || {})
    if (window.fbq) window.fbq(custom ? "trackCustom" : "track", name, params)
  }
  pixel(B.pixel)
  var utm = {}
  try {
    var q = new URLSearchParams(location.search)
    q.forEach(function (v, k) { if (/^(utm_[a-z_]+|fbclid|ad_id|adset_id|campaign_id|placement)$/.test(k)) utm[k] = v })
    if (Object.keys(utm).length) sessionStorage.setItem("vsb_utm", JSON.stringify(utm))
    else utm = JSON.parse(sessionStorage.getItem("vsb_utm") || "{}")
  } catch (e) {}

  function call(body) {
    return fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return { error: "network" } }).then(function (j) { j._status = r.status; return j }) })
      .catch(function () { return { error: "network" } })
  }
  var ERR = {
    invalid_email: "Please enter a valid email address.",
    consent_required: "Please check the box to continue.",
    invalid_phone: "Please enter a valid U.S. mobile number.",
    phone_already_entered: "That phone number is already signed up for this county.",
    too_many_codes: "Too many codes requested. Please wait a few minutes and try again.",
    wrong_code: "That code didn't match. Check the text and try again.",
    code_expired: "That code expired. Tap 'Send a new code'.",
    too_many_attempts: "Too many tries. Tap 'Send a new code'.",
    invalid_code: "Enter the 6-digit code.",
    invalid_street: "Please enter your street address (number and street).",
    invalid_city: "Please enter your city or town.",
    invalid_zip: "Please enter a 5-digit ZIP code.",
    homeowner_required: "Please choose Yes or No.",
    rate_limited: "Too many tries from this connection. Please wait a bit.",
    sms_not_configured: "Texting is down for a moment. Please try again shortly.",
    send_failed: "We couldn't text that number. Check it and try again.",
    daily_cap: "We've hit today's sign-up limit. Please try again tomorrow.",
    unauthorized: "Your session expired. Please start again.",
    network: "Connection problem. Please try again."
  }
  function errText(j) { return ERR[j.error] || "Something went wrong. Please try again." }
  function busy(btn, on) { if (btn) { btn.disabled = on; if (on) { btn.dataset.t = btn.textContent; btn.textContent = "One moment..." } else if (btn.dataset.t) btn.textContent = btn.dataset.t } }
  function session() { try { return localStorage.getItem(KEY) } catch (e) { return null } }
  function setSession(s) { try { s ? localStorage.setItem(KEY, s) : localStorage.removeItem(KEY) } catch (e) {} }

  // ================================================================ funnel
  var flow = $("#flow")
  if (flow) {
    var STEPS = ["email", "phone", "code", "address", "fb", "done"]
    var show = function (name) {
      STEPS.forEach(function (s) { var el = $("#step-" + s); if (el) el.classList.toggle("hidden", s !== name) })
      var idx = STEPS.indexOf(name)
      document.querySelectorAll(".steps i").forEach(function (el, i) { el.classList.toggle("on", i <= idx) })
      document.body.dataset.step = name
      var first = $("#step-" + name + " input:not([type=hidden]):not([type=checkbox]):not([type=radio])")
      if (first && name !== "email") setTimeout(function () { try { first.focus({ preventScroll: true }) } catch (e) {} }, 50)
      if (name !== "email" && flow.getBoundingClientRect().top < 0) flow.scrollIntoView({ behavior: "smooth", block: "start" })
    }
    var stepFor = function (s) {
      return { email_only: "phone", phone_pending: "phone", verified: "address", address_saved: "fb", complete: "done" }[s.status] || "email"
    }
    var lastPhone = ""
    var loginMode = false

    // resume
    var sess = session()
    if (sess) call({ action: "me", session: sess }).then(function (j) {
      if (j.subscriber) show(stepFor(j.subscriber)); else setSession(null)
    })

    $("#f-email").addEventListener("submit", function (e) {
      e.preventDefault()
      var btn = e.submitter, err = $("#e-email")
      err.textContent = ""
      var email = $("#email").value.trim()
      if (!$("#email-consent").checked) { err.textContent = ERR.consent_required; return }
      busy(btn, true)
      call({ action: "signup_email", county: COUNTY, email: email, email_consent: true, utm: utm, website: $("#website").value, referrer: document.referrer || null, campaign: utm.utm_campaign || null })
        .then(function (j) {
          busy(btn, false)
          if (j.session) { setSession(j.session); track("Lead"); show("phone"); return }
          if (j.error === "already_subscribed") { err.innerHTML = "You're already subscribed. <a href='issues/'>Log in to read the newsletter</a>."; return }
          if (j.error === "login_to_continue") { loginMode = true; startLogin(email, btn, err); return }
          err.textContent = errText(j)
        })
    })
    function startLogin(email, btn, err) {
      busy(btn, true)
      call({ action: "login_start", county: COUNTY, email: email }).then(function (j) {
        busy(btn, false)
        if (j.sent) { $("#code-to").textContent = "the phone ending in " + j.phone_last4; $("#code-caption").textContent = "Welcome back"; show("code"); return }
        err.textContent = errText(j)
      })
    }

    $("#f-phone").addEventListener("submit", function (e) {
      e.preventDefault()
      var btn = e.submitter, err = $("#e-phone")
      err.textContent = ""
      if (!$("#sms-consent").checked) { err.textContent = ERR.consent_required; return }
      lastPhone = $("#phone").value
      busy(btn, true)
      call({ action: "send_code", session: session(), phone: lastPhone, sms_consent: true, consent_text: $("#sms-consent-text").textContent.trim(), website: $("#website").value })
        .then(function (j) {
          busy(btn, false)
          if (j.ok) { $("#code-to").textContent = lastPhone; show("code"); return }
          if (j.error === "unauthorized") { setSession(null); show("email") }
          err.textContent = errText(j)
        })
    })
    var code = $("#code")
    code.addEventListener("input", function () { code.value = code.value.replace(/\D/g, "").slice(0, 6) })
    $("#f-code").addEventListener("submit", function (e) {
      e.preventDefault()
      var btn = e.submitter, err = $("#e-code")
      err.textContent = ""
      busy(btn, true)
      var p = loginMode
        ? call({ action: "login_verify", county: COUNTY, email: $("#email").value.trim(), code: code.value })
        : call({ action: "verify_code", session: session(), code: code.value })
      p.then(function (j) {
        busy(btn, false)
        if (loginMode && j.session) { setSession(j.session); loginMode = false; show(stepFor(j.subscriber)); return }
        if (j.ok) { track("CompleteRegistration"); show("address"); return }
        err.textContent = errText(j)
      })
    })
    $("#resend").addEventListener("click", function (e) {
      e.preventDefault()
      if (loginMode) return startLogin($("#email").value.trim(), null, $("#e-code"))
      show("phone")
    })

    // address
    var zip = $("#zip"), zipWarn = $("#zip-warn")
    function checkZip() {
      var z = zip.value.replace(/\D/g, "").slice(0, 5)
      zipWarn.classList.toggle("hidden", !(z.length === 5 && ZIPS.length && ZIPS.indexOf(z) === -1))
    }
    zip.addEventListener("input", checkZip); zip.addEventListener("blur", checkZip)
    $("#f-address").addEventListener("submit", function (e) {
      e.preventDefault()
      var btn = e.submitter, err = $("#e-address")
      err.textContent = ""
      var own = document.querySelector("input[name=own]:checked")
      if (!own) { err.textContent = ERR.homeowner_required; return }
      busy(btn, true)
      call({ action: "save_address", session: session(), street: $("#street").value, city: $("#city").value, state: $("#state").value, zip: zip.value, is_homeowner: own.value === "yes" })
        .then(function (j) {
          busy(btn, false)
          if (j.ok) {
            track("SubmitApplication", { homeowner: own.value }, false)
            $("#fb-note").textContent = j.airpods_eligible
              ? "You're entered in the free AirPods drawing."
              : "You're subscribed to the newsletter and the free mailer. The AirPods drawing is for homeowners only, so this entry isn't in the drawing."
            show("fb"); return
          }
          if (j.error === "unauthorized") { setSession(null); show("email") }
          err.textContent = errText(j)
        })
    })
    function finish(clicked) {
      call({ action: "complete", session: session(), fb_clicked: clicked }).then(function () { if (clicked) track("FacebookLikeClick", {}, true); show("done") })
    }
    $("#fb-like").addEventListener("click", function () { finish(true) })
    $("#fb-skip").addEventListener("click", function (e) { e.preventDefault(); finish(false) })
  }

  // ================================================================ login-gated issues
  var issues = $("#issues")
  if (issues) {
    var loginBox = $("#login"), list = $("#issue-list"), lerr = $("#e-login"), email = ""
    function load() {
      var s = session()
      if (!s) { loginBox.classList.remove("hidden"); return }
      call({ action: "issues", session: s }).then(function (j) {
        if (j.error) { setSession(null); loginBox.classList.remove("hidden"); return }
        loginBox.classList.add("hidden"); list.classList.remove("hidden")
        $("#who").textContent = j.subscriber.email
        list.querySelector(".items").innerHTML = j.issues.length ? j.issues.map(function (i) {
          var d = new Date(i.published_at).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" })
          return "<div class='issue'><div class='meta'>" + (i.kind === "events" ? "Events" : "Issue") + " · " + d + "</div><h3>" + i.title.replace(/</g, "&lt;") +
            (i.is_placeholder ? "<span class='ph'>Coming this week</span>" : "") + "</h3>" + i.body_html + "</div>"
        }).join("") : "<p>No issues yet. The first one is on its way.</p>"
      })
    }
    $("#f-login").addEventListener("submit", function (e) {
      e.preventDefault()
      var btn = e.submitter; lerr.textContent = ""
      email = $("#login-email").value.trim()
      busy(btn, true)
      call({ action: "login_start", county: COUNTY, email: email }).then(function (j) {
        busy(btn, false)
        if (j.sent) { $("#login-code-to").textContent = j.phone_last4; $("#f-login").classList.add("hidden"); $("#f-login-code").classList.remove("hidden"); return }
        if (j.need_signup) { lerr.innerHTML = "We don't have a verified sign-up for that email yet. <a href='../'>Join free here</a> (takes 30 seconds)."; return }
        lerr.textContent = errText(j)
      })
    })
    $("#f-login-code").addEventListener("submit", function (e) {
      e.preventDefault()
      var btn = e.submitter; lerr.textContent = ""
      busy(btn, true)
      call({ action: "login_verify", county: COUNTY, email: email, code: $("#login-code").value }).then(function (j) {
        busy(btn, false)
        if (j.session) { setSession(j.session); load(); return }
        lerr.textContent = errText(j)
      })
    })
    $("#logout").addEventListener("click", function (e) {
      e.preventDefault(); call({ action: "logout", session: session() }); setSession(null); location.reload()
    })
    load()
  }

  // ================================================================ hub login / waitlist
  var hub = $("#hub-login")
  if (hub) {
    hub.addEventListener("submit", function (e) {
      e.preventDefault()
      var btn = e.submitter, err = $("#e-hub"), c = $("#hub-county"), opt = c.options[c.selectedIndex]
      err.textContent = ""
      if (opt.dataset.live === "1") { location.href = opt.dataset.url + "issues/"; return }
      var em = $("#hub-email").value.trim()
      busy(btn, true)
      fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "login_start", county: c.value, email: em, utm: utm }) })
        .then(function (r) { return r.json() }).then(function (j) {
          busy(btn, false)
          if (j.coming_soon) {
            try { localStorage.setItem("vsb_" + c.value + "_session", j.session) } catch (x) {}
            $("#hub-soon-name").textContent = opt.textContent.replace(/ \(.*/, "")
            hub.classList.add("hidden"); $("#hub-soon").classList.remove("hidden"); return
          }
          err.textContent = errText(j)
        }).catch(function () { busy(btn, false); err.textContent = ERR.network })
    })
    $("#hub-county").addEventListener("change", function () {
      var o = this.options[this.selectedIndex]
      $("#hub-email-wrap").classList.toggle("hidden", o.dataset.live === "1")
      $("#hub-btn").textContent = o.dataset.live === "1" ? "Go to log in" : "Join the waitlist"
    })
  }
})()
