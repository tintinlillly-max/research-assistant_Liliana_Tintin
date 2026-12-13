/*
	Research Assistant page behavior.
	The page talks to Supabase for tables and files.
	Speech, explanations, search, and exports go through the local server.
	Secret keys are not in this file.
*/
(function () {
	var MAX_BYTES = 25 * 1024 * 1024;
	var FREE_BYTES = 1024 * 1024 * 1024;
	var SKIP_WORDS = { this: 1, is: 1, was: 1, his: 1, as: 1, has: 1, us: 1, its: 1 };

	var body = document.body;
	var menuToggle = document.getElementById("menu-toggle");
	var navBackdrop = document.getElementById("nav-backdrop");
	var settingsToggle = document.getElementById("settings-toggle");
	var settingsMenu = document.getElementById("settings-menu");
	var searchForm = document.getElementById("search-form");
	var articleSearch = document.getElementById("article-search");
	var profileRoot = document.getElementById("profile-root");
	var profileClose = document.getElementById("profile-close");
	var profileBackdrop = document.getElementById("profile-backdrop");
	var fileInput = document.getElementById("recording-file");
	var uploadBtn = document.getElementById("upload-btn");
	var dropzone = document.getElementById("dropzone");
	var codingPanel = document.getElementById("coding-panel");
	var codingWho = document.getElementById("coding-who");
	var codingForm = document.getElementById("coding-form");
	var codingClose = document.getElementById("coding-close");
	var codingSave = document.getElementById("coding-save");
	var explainBtn = document.getElementById("explain-btn");
	var exportBtn = document.getElementById("export-btn");
	var closeStudyBtn = document.getElementById("close-study");
	var signInRoot = null;
	var signInForm = null;
	var accountRoot = document.getElementById("account-root");
	var privacyRoot = document.getElementById("privacy-root");
	var signOutItem = document.getElementById("sign-out-item");
	var lastProfileButton = null;
	var lastCodingRow = null;
	var supabase = null;
	var students = [];
	var recordings = [];
	var articles = [];
	var studyClosed = false;
	var currentRecording = null;
	var playbackAudio = null;
	var playbackTimer = null;
	var codingSliceTimer = null;
	var playbackPlan = null;
	var playbackChoices = {};
	var PLAYBACK_ANSWERS = [
		"I heard the /s/ clearly",
		"It was hidden",
		"It was missing"
	];
	var codingWave = null;
	var waveToken = 0;
	var signedCache = {};
	var signedIn = false;

	function showMessage(text) {
		var box = document.getElementById("app-message");
		if (!box) {
			return;
		}
		box.textContent = text;
		box.hidden = !text;
	}

	function report(service, err) {
		console.error(err);
		var text = err && err.message && err.message.indexOf("Could not connect") === 0
			? err.message
			: "Could not connect to " + service + ", please try again";
		showMessage(text);
	}

	function studentById(id) {
		var i;
		for (i = 0; i < students.length; i += 1) {
			if (students[i].id === id) {
				return students[i];
			}
		}
		return null;
	}

	function studentIsPending(name) {
		var i;
		for (i = 0; i < students.length; i += 1) {
			if (students[i].name === name) {
				return students[i].consent_status !== "signed";
			}
		}
		return false;
	}

	function setNavOpen(open) {
		body.classList.toggle("is-nav-open", open);
		if (menuToggle) {
			menuToggle.setAttribute("aria-expanded", open ? "true" : "false");
			menuToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
		}
	}

	function closeNav() {
		setNavOpen(false);
	}

	function closeSettings() {
		if (!settingsMenu || !settingsToggle) {
			return;
		}
		settingsMenu.hidden = true;
		settingsToggle.setAttribute("aria-expanded", "false");
	}

	function syncPlayback() {
		var onPlayback = window.location.hash === "#playback";
		var wasPlayback = body.classList.contains("is-playback");
		var table;
		body.classList.toggle("is-playback", onPlayback);
		if (onPlayback) {
			closeNav();
			closeSettings();
			renderPlayback();
			return;
		}
		if (wasPlayback) {
			table = document.getElementById("recording-table");
			if (table) {
				table.scrollIntoView({ block: "start" });
			}
		}
	}

	function openSignIn() {
		if (!signInRoot) {
			return;
		}
		var err = document.getElementById("signin-error");
		if (err) {
			err.hidden = true;
		}
		signInRoot.hidden = false;
		var email = document.getElementById("signin-email");
		if (email) {
			email.focus();
		}
	}

	function closeSignIn() {
		if (signInRoot) {
			signInRoot.hidden = true;
		}
	}

	function resetPasswordForm() {
		var form = document.getElementById("password-form");
		var message = document.getElementById("password-message");
		if (form) {
			form.reset();
			form.hidden = true;
		}
		if (message) {
			message.hidden = true;
			message.textContent = "";
		}
	}

	function openAccount() {
		var emailEl = document.getElementById("account-email");
		var changeBtn = document.getElementById("change-password-btn");
		closePrivacy();
		resetPasswordForm();
		if (emailEl) {
			emailEl.textContent = "Sign in to see the teacher email.";
		}
		if (changeBtn) {
			changeBtn.hidden = true;
		}
		if (!accountRoot) {
			return;
		}
		accountRoot.hidden = false;
		if (!supabase || !signedIn) {
			return;
		}
		supabase.auth.getSession().then(function (session) {
			var user = session.data.session && session.data.session.user;
			if (emailEl) {
				emailEl.textContent = user && user.email ? user.email : "Sign in to see the teacher email.";
			}
			if (changeBtn) {
				changeBtn.hidden = !(user && user.email);
			}
		}).catch(function (err) {
			console.error(err);
			if (emailEl) {
				emailEl.textContent = "Could not connect to Supabase, please try again";
			}
		});
	}

	function closeAccount() {
		if (!accountRoot || accountRoot.hidden) {
			return;
		}
		resetPasswordForm();
		accountRoot.hidden = true;
	}

	function openPrivacy() {
		closeAccount();
		if (privacyRoot) {
			privacyRoot.hidden = false;
		}
	}

	function closePrivacy() {
		if (privacyRoot && !privacyRoot.hidden) {
			privacyRoot.hidden = true;
		}
	}

	function setSignedIn(on) {
		signedIn = !!on;
		if (signOutItem) {
			signOutItem.textContent = signedIn ? "Sign out" : "Sign in";
		}
	}

	function applyReadOnly(closed) {
		var uploads;
		studyClosed = closed;
		body.classList.toggle("is-readonly", closed);
		var nodes = document.querySelectorAll("#playback input, #add-student-form input, #add-student-form select, #add-student-form button, #coding-save");
		var i;
		for (i = 0; i < nodes.length; i += 1) {
			nodes[i].disabled = closed;
		}
		uploads = document.querySelectorAll("#upload-student, #upload-task, #upload-btn, #dropzone");
		for (i = 0; i < uploads.length; i += 1) {
			uploads[i].disabled = false;
		}
		var note = document.getElementById("retention-note");
		if (note && closed) {
			note.hidden = false;
		}
	}

	function openProfile(source) {
		var row = source.closest("tr");
		var id = row.getAttribute("data-id");
		var student = studentById(id);
		var name = student ? student.name : row.querySelector(".student-name").textContent.trim();
		var levelSelect = document.getElementById("profile-level");
		var contact = document.getElementById("profile-contact");
		var consentSelect = document.getElementById("profile-consent");
		var saved = document.getElementById("profile-saved");
		var form = document.getElementById("profile-form");
		var recordingsBox = document.getElementById("profile-recordings");
		var list = document.createElement("ul");
		var found = 0;
		var i;
		var item;
		lastProfileButton = row.querySelector(".open-profile") || source;
		document.getElementById("profile-name").textContent = name;
		if (form) {
			form.setAttribute("data-id", id);
		}
		if (levelSelect) {
			levelSelect.value = student && student.level === "B1" ? "B1" : "A2";
		}
		if (contact) {
			contact.value = student && student.parent_contact ? student.parent_contact : "";
		}
		if (consentSelect) {
			consentSelect.value = student && student.consent_status === "signed" ? "signed" : "pending";
		}
		if (saved) {
			saved.hidden = true;
		}
		recordingsBox.textContent = "";
		for (i = 0; i < recordings.length; i += 1) {
			if (recordings[i].student_id === id) {
				item = document.createElement("li");
				item.textContent = (recordings[i].task_name || "Recording") + " — " + (recordings[i].date || "") + " — " + (recordings[i].status || "");
				list.appendChild(item);
				found += 1;
			}
		}
		if (!found) {
			recordingsBox.textContent = "No recordings yet";
		} else {
			recordingsBox.appendChild(list);
		}
		profileRoot.hidden = false;
		if (levelSelect) {
			levelSelect.focus();
		}
	}

	function saveProfile(event) {
		var form = event.target;
		var id = form.getAttribute("data-id");
		var level = document.getElementById("profile-level").value;
		var contact = document.getElementById("profile-contact").value.trim();
		var consent = document.getElementById("profile-consent").value;
		var saveButton = document.getElementById("profile-save");
		var saved = document.getElementById("profile-saved");
		event.preventDefault();
		if (!id || !supabase) {
			report("Supabase", new Error("No client"));
			return;
		}
		if (saveButton) {
			saveButton.disabled = true;
		}
		if (saved) {
			saved.hidden = true;
		}
		supabase.from("students").update({
			level: level,
			parent_contact: contact,
			consent_status: consent
		}).eq("id", id).select().single().then(function (result) {
			var i;
			var fresh;
			if (result.error) {
				throw result.error;
			}
			for (i = 0; i < students.length; i += 1) {
				if (students[i].id === result.data.id) {
					students[i] = result.data;
				}
			}
			renderStudents();
			renderRecordings();
			renderStats();
			fresh = document.querySelector("#student-table tbody tr[data-id=\"" + result.data.id + "\"] .open-profile");
			if (fresh) {
				lastProfileButton = fresh;
			}
			if (saved) {
				saved.hidden = false;
			}
			showMessage("");
		}).catch(function (err) {
			report("Supabase", err);
		}).then(function () {
			if (saveButton) {
				saveButton.disabled = false;
			}
		});
	}

	function closeProfile() {
		if (!profileRoot || profileRoot.hidden) {
			return;
		}
		profileRoot.hidden = true;
		if (lastProfileButton) {
			lastProfileButton.focus();
		}
	}

	function formatMs(ms) {
		var totalSec = Math.max(0, Number(ms || 0) / 1000);
		var minutes = Math.floor(totalSec / 60);
		var seconds = totalSec - minutes * 60;
		var mm = minutes < 10 ? "0" + minutes : String(minutes);
		var ss = seconds < 10 ? "0" + seconds.toFixed(2) : seconds.toFixed(2);
		return mm + ":" + ss;
	}

	function isTarget(word) {
		var clean = String(word || "").replace(/[^a-zA-Z']/g, "");
		if (clean.length < 3) {
			return false;
		}
		if (SKIP_WORDS[clean.toLowerCase()]) {
			return false;
		}
		return /s$/i.test(clean);
	}

	function transcriptWords(recording) {
		var raw = recording && recording.transcript_json;
		if (!raw) {
			return [];
		}
		if (typeof raw === "string") {
			try {
				raw = JSON.parse(raw);
			} catch (err) {
				console.error(err);
				return [];
			}
		}
		return raw.words || [];
	}

	function destroyWave() {
		clearCodingSlice();
		if (codingWave) {
			try {
				codingWave.destroy();
			} catch (err) {
				console.error(err);
			}
			codingWave = null;
		}
		syncCodingTransport();
	}

	function savedChoice(recording, word, index) {
		var list = recording && recording.sound_tags_json && recording.sound_tags_json.words;
		var i;
		if (!list || !list.length) {
			return null;
		}
		for (i = 0; i < list.length; i += 1) {
			if (list[i].word === word.word && list[i].start_ms != null && Number(list[i].start_ms) === Number(word.start_ms || 0)) {
				return list[i];
			}
		}
		if (list[index] && list[index].word === word.word) {
			return list[index];
		}
		return null;
	}

	function addOptions(select, pairs, selected) {
		var i;
		var option;
		for (i = 0; i < pairs.length; i += 1) {
			option = document.createElement("option");
			option.value = pairs[i][0];
			option.textContent = pairs[i][1];
			if (selected && selected === pairs[i][0]) {
				option.selected = true;
			}
			select.appendChild(option);
		}
	}

	function summaryText(correct, total, counts) {
		var pct = total ? Math.round((correct / total) * 100) : 0;
		return "TLU: " + pct + "% (" + correct + "/" + total + "). Sound tags: " +
			counts.clear + " clear /s/, " + counts.hidden + " hidden /s/, " +
			counts.dropped + " dropped, " + counts.eu + " eu added.";
	}

	function codingRows() {
		var bodyEl = document.querySelector("#coding-table tbody");
		if (!bodyEl) {
			return [];
		}
		return bodyEl.querySelectorAll("tr[data-word]");
	}

	function rowCounts() {
		var rows = codingRows();
		var counts = { clear: 0, hidden: 0, dropped: 0, eu: 0 };
		var correct = 0;
		var total = 0;
		var i;
		var tlu;
		var sound;
		var scored;
		for (i = 0; i < rows.length; i += 1) {
			scored = rows[i].getAttribute("data-target") === "yes";
			if (!scored) {
				continue;
			}
			total += 1;
			tlu = rows[i].querySelector("[data-kind='tlu']");
			sound = rows[i].querySelector("[data-kind='sound']");
			if (tlu && tlu.value === "correct") {
				correct += 1;
			}
			if (sound && counts.hasOwnProperty(sound.value)) {
				counts[sound.value] += 1;
			}
		}
		return { correct: correct, total: total, counts: counts };
	}

	function updateSummary() {
		var box = document.getElementById("coding-summary");
		var tally;
		if (!box) {
			return;
		}
		tally = rowCounts();
		box.textContent = summaryText(tally.correct, tally.total, tally.counts);
	}

	function fillCoding(recording) {
		var words = transcriptWords(recording);
		var bodyEl = document.querySelector("#coding-table tbody");
		var targets = 0;
		var i;
		var tr;
		var td;
		var wordText;
		var prior;
		var tlu;
		var sound;
		var play;
		if (!bodyEl) {
			return;
		}
		bodyEl.textContent = "";
		if (!words.length) {
			tr = document.createElement("tr");
			td = document.createElement("td");
			td.colSpan = 6;
			td.textContent = "No transcript yet.";
			tr.appendChild(td);
			bodyEl.appendChild(tr);
		}
		for (i = 0; i < words.length; i += 1) {
			prior = savedChoice(recording, words[i], i);
			tr = document.createElement("tr");
			tr.setAttribute("data-word", words[i].word || "");
			tr.setAttribute("data-start", String(words[i].start_ms || 0));
			tr.setAttribute("data-end", String(words[i].end_ms || 0));
			tr.setAttribute("data-target", isTarget(words[i].word) ? "yes" : "no");
			if (isTarget(words[i].word)) {
				targets += 1;
				tr.className = "is-target";
			}
			td = document.createElement("td");
			if (isTarget(words[i].word)) {
				wordText = document.createElement("span");
				wordText.className = "target-word";
				wordText.textContent = words[i].word || "";
				td.appendChild(wordText);
			} else {
				td.textContent = words[i].word || "";
			}
			tr.appendChild(td);
			td = document.createElement("td");
			td.textContent = formatMs(words[i].start_ms);
			tr.appendChild(td);
			td = document.createElement("td");
			td.textContent = formatMs(words[i].end_ms);
			tr.appendChild(td);
			td = document.createElement("td");
			tlu = document.createElement("select");
			tlu.className = "coding-select";
			tlu.setAttribute("data-kind", "tlu");
			tlu.setAttribute("aria-label", "TLU for " + (words[i].word || "word"));
			addOptions(tlu, [["", "Choose"], ["correct", "correct"], ["incorrect", "incorrect"]], prior && prior.tlu);
			if (studyClosed) {
				tlu.disabled = true;
			}
			td.appendChild(tlu);
			tr.appendChild(td);
			td = document.createElement("td");
			sound = document.createElement("select");
			sound.className = "coding-select";
			sound.setAttribute("data-kind", "sound");
			sound.setAttribute("aria-label", "Sound tag for " + (words[i].word || "word"));
			addOptions(sound, [["", "Choose"], ["clear", "clear /s/"], ["hidden", "hidden /s/"], ["dropped", "dropped"], ["eu", "\"eu\" added"]], prior && prior.sound);
			if (studyClosed) {
				sound.disabled = true;
			}
			td.appendChild(sound);
			tr.appendChild(td);
			td = document.createElement("td");
			play = document.createElement("button");
			play.type = "button";
			play.className = "play-slice";
			play.textContent = "Play 0.5s";
			play.setAttribute("data-start", String(words[i].start_ms || 0));
			td.appendChild(play);
			tr.appendChild(td);
			bodyEl.appendChild(tr);
		}
		if (codingSave) {
			codingSave.disabled = studyClosed || targets === 0;
		}
		updateSummary();
		mountWave(recording, words);
	}

	async function signedRecordingUrl(path) {
		var cached = signedCache[path];
		var signed;
		if (!path || !supabase) {
			throw new Error("Could not connect to Supabase, please try again");
		}
		if (cached && cached.until > Date.now()) {
			return cached.url;
		}
		signed = await supabase.storage.from("recordings").createSignedUrl(path, 600);
		if (signed.error || !signed.data || !signed.data.signedUrl) {
			throw signed.error || new Error("No signed url");
		}
		signedCache[path] = { url: signed.data.signedUrl, until: Date.now() + 540000 };
		return signed.data.signedUrl;
	}

	async function mountWave(recording, words) {
		var box = document.getElementById("coding-wave");
		var regions;
		var url;
		var token;
		waveToken += 1;
		token = waveToken;
		destroyWave();
		if (!box) {
			return;
		}
		box.textContent = "";
		if (!recording || !recording.audio_url) {
			box.textContent = "Audio will be available once a recording is uploaded.";
			return;
		}
		if (typeof WaveSurfer === "undefined" || typeof WaveSurfer.Regions !== "function") {
			box.textContent = "Could not connect to the waveform, please try again";
			console.error("WaveSurfer is not loaded");
			return;
		}
		try {
			url = await signedRecordingUrl(recording.audio_url);
			if (token !== waveToken) {
				return;
			}
			regions = new WaveSurfer.Regions();
			codingWave = WaveSurfer.create({
				container: box,
				waveColor: "#93c5fd",
				progressColor: "#3B82F6",
				cursorColor: "#1d4ed8",
				height: 96,
				url: url,
				plugins: [regions]
			});
			codingWave.on("play", syncCodingTransport);
			codingWave.on("pause", syncCodingTransport);
			codingWave.on("timeupdate", syncCodingTransport);
			codingWave.on("finish", syncCodingTransport);
			codingWave.on("seeking", syncCodingTransport);
			codingWave.on("ready", function () {
				syncCodingTransport();
				var i;
				var start;
				var end;
				for (i = 0; i < words.length; i += 1) {
					if (!isTarget(words[i].word)) {
						continue;
					}
					start = Number(words[i].start_ms || 0) / 1000;
					end = Number(words[i].end_ms || 0) / 1000;
					if (end <= start) {
						end = start + 0.3;
					}
					regions.addRegion({
						start: start,
						end: end,
						content: words[i].word,
						color: "rgba(253, 230, 138, 0.9)",
						drag: false,
						resize: false
					});
				}
			});
		} catch (err) {
			report("Supabase", err);
			box.textContent = "Audio will be available once a recording is uploaded.";
		}
	}

	function formatClock(seconds) {
		var total = Math.floor(Math.max(0, Number(seconds) || 0));
		var minutes = Math.floor(total / 60);
		var secs = total % 60;
		var mm = minutes < 10 ? "0" + minutes : String(minutes);
		var ss = secs < 10 ? "0" + secs : String(secs);
		return mm + ":" + ss;
	}

	function paintTransport(button, mode) {
		var icon = button ? button.querySelector(".icon") : null;
		var label = button ? button.querySelector(".transport-label") : null;
		if (!button) {
			return;
		}
		if (mode === "resume") {
			button.disabled = false;
			if (icon) {
				icon.className = "icon solid fa-play";
			}
			if (label) {
				label.textContent = "Resume";
			}
			button.setAttribute("aria-label", "Resume");
			return;
		}
		if (mode === "pause") {
			button.disabled = false;
			if (icon) {
				icon.className = "icon solid fa-pause";
			}
			if (label) {
				label.textContent = "Pause";
			}
			button.setAttribute("aria-label", "Pause");
			return;
		}
		button.disabled = true;
		if (icon) {
			icon.className = "icon solid fa-pause";
		}
		if (label) {
			label.textContent = "Pause";
		}
		button.setAttribute("aria-label", "Pause");
	}

	function codingMedia() {
		if (codingWave && typeof codingWave.getMediaElement === "function") {
			return codingWave.getMediaElement();
		}
		return null;
	}

	function clearCodingSlice() {
		if (codingSliceTimer) {
			clearTimeout(codingSliceTimer);
			codingSliceTimer = null;
		}
	}

	function clearPlaybackTimer() {
		if (playbackTimer) {
			clearTimeout(playbackTimer);
			playbackTimer = null;
		}
	}

	function syncOneTransport(media, pauseId, stopId, timeId) {
		var pauseBtn = document.getElementById(pauseId);
		var stopBtn = document.getElementById(stopId);
		var timeEl = document.getElementById(timeId);
		var time = media ? media.currentTime || 0 : 0;
		var playing = !!(media && !media.paused && !media.ended);
		if (timeEl) {
			timeEl.textContent = formatClock(playing || time > 0.05 ? time : 0);
		}
		if (playing) {
			paintTransport(pauseBtn, "pause");
		} else if (media && !media.ended && time > 0.05) {
			paintTransport(pauseBtn, "resume");
		} else {
			paintTransport(pauseBtn, "idle");
		}
		if (stopBtn) {
			stopBtn.disabled = !(playing || time > 0.05);
		}
	}

	function syncCodingTransport() {
		var media = codingMedia();
		if (!media && !codingWave) {
			media = playbackAudio;
		}
		syncOneTransport(media, "coding-pause", "coding-stop", "coding-time");
	}

	function syncClipTransport() {
		syncOneTransport(playbackAudio, "clip-pause", "clip-stop", "clip-time");
	}

	function bindClipMedia(audio) {
		function sync() {
			syncClipTransport();
			if (!codingMedia()) {
				syncCodingTransport();
			}
		}
		audio.addEventListener("play", sync);
		audio.addEventListener("pause", sync);
		audio.addEventListener("timeupdate", sync);
		audio.addEventListener("seeked", sync);
		audio.addEventListener("ended", sync);
		audio.addEventListener("error", function () {
			audio.pause();
			sync();
		});
	}

	function seekAndPlay(media, start, afterPlay) {
		function begin() {
			function go() {
				var promise;
				media.removeEventListener("seeked", go);
				promise = media.play();
				if (promise && typeof promise.then === "function") {
					promise.then(function () {
						if (!media.paused && afterPlay) {
							afterPlay();
						}
					}).catch(function (err) {
						report("Supabase", err);
					});
					return;
				}
				if (afterPlay) {
					afterPlay();
				}
			}
			if (start > 0 && Math.abs((media.currentTime || 0) - start) > 0.05) {
				media.addEventListener("seeked", go);
				try {
					media.currentTime = start;
				} catch (err) {
					media.removeEventListener("seeked", go);
					go();
				}
				return;
			}
			if (start > 0) {
				try {
					media.currentTime = start;
				} catch (err) {
					console.error(err);
				}
			}
			go();
		}
		if (media.readyState >= 1) {
			begin();
			return;
		}
		media.addEventListener("loadedmetadata", begin, { once: true });
	}

	function toggleMedia(media, clearTimer) {
		var promise;
		if (!media) {
			return;
		}
		if (!media.paused && !media.ended) {
			if (clearTimer) {
				clearTimer();
			}
			media.pause();
			return;
		}
		if (media.paused && !media.ended && media.currentTime > 0.05) {
			promise = media.play();
			if (promise && typeof promise.catch === "function") {
				promise.catch(function (err) {
					report("Supabase", err);
				});
			}
		}
	}

	function stopMedia(media, clearTimer) {
		if (clearTimer) {
			clearTimer();
		}
		if (!media) {
			return;
		}
		media.pause();
		try {
			media.currentTime = 0;
		} catch (err) {
			console.error(err);
		}
	}

	function playUrlSlice(url, startMs) {
		var start = Number(startMs || 0) / 1000;
		var audio;
		if (playbackAudio) {
			playbackAudio.pause();
		}
		clearPlaybackTimer();
		audio = new Audio(url);
		playbackAudio = audio;
		bindClipMedia(audio);
		function stopSoon() {
			clearPlaybackTimer();
			playbackTimer = setTimeout(function () {
				if (playbackAudio === audio && !audio.paused) {
					audio.pause();
				}
			}, 500);
		}
		function begin() {
			return audio.play().then(function () {
				if (playbackAudio === audio && !audio.paused) {
					stopSoon();
				}
			});
		}
		if (start <= 0) {
			return begin();
		}
		return new Promise(function (resolve, reject) {
			function go() {
				audio.removeEventListener("seeked", go);
				begin().then(resolve).catch(reject);
			}
			audio.addEventListener("seeked", go);
			if (audio.readyState >= 1) {
				audio.currentTime = start;
			} else {
				audio.addEventListener("loadedmetadata", function () {
					audio.currentTime = start;
				});
			}
		});
	}

	function playHalfSecond(startMs) {
		var start = Number(startMs || 0) / 1000;
		var path = currentRecording && currentRecording.audio_url;
		var media = codingMedia();
		if (media) {
			if (playbackAudio && playbackAudio !== media) {
				playbackAudio.pause();
			}
			clearCodingSlice();
			seekAndPlay(media, start, function () {
				clearCodingSlice();
				codingSliceTimer = setTimeout(function () {
					if (!media.paused) {
						media.pause();
					}
				}, 500);
			});
			return;
		}
		if (!path) {
			window.alert("Audio will be available once a recording is uploaded.");
			return;
		}
		signedRecordingUrl(path).then(function (url) {
			return playUrlSlice(url, startMs);
		}).catch(function (err) {
			report("Supabase", err);
		});
	}

	function openCoding(row) {
		var id = row.getAttribute("data-id");
		var recording = null;
		var i;
		for (i = 0; i < recordings.length; i += 1) {
			if (recordings[i].id === id) {
				recording = recordings[i];
			}
		}
		var student = recording ? studentById(recording.student_id) : null;
		var name = student ? student.name : row.getAttribute("data-student");
		if (studentIsPending(name) || (student && student.consent_status !== "signed")) {
			window.alert("Consent pending. This student cannot be coded until consent is signed.");
			return;
		}
		currentRecording = recording;
		lastCodingRow = row;
		var after = document.getElementById("after-coding");
		if (after) {
			after.hidden = true;
		}
		codingWho.textContent = name + " — " + (recording ? recording.task_name : "") + " — " + (recording ? recording.date : "");
		fillCoding(recording);
		codingPanel.hidden = false;
		var codingTitle = document.getElementById("coding-title");
		if (codingTitle) {
			codingTitle.setAttribute("tabindex", "-1");
			codingTitle.focus();
		}
		codingPanel.scrollIntoView({ block: "start" });
	}

	function closeCoding() {
		if (!codingPanel || codingPanel.hidden) {
			return;
		}
		codingPanel.hidden = true;
		destroyWave();
		currentRecording = null;
		if (lastCodingRow) {
			var back = lastCodingRow.querySelector(".row-open");
			if (back) {
				back.focus();
			}
		}
	}

	function selectTab(tab) {
		var tabs = document.querySelectorAll(".tabs [role='tab']");
		var i;
		var panel;
		for (i = 0; i < tabs.length; i += 1) {
			panel = document.getElementById(tabs[i].getAttribute("aria-controls"));
			if (tabs[i] === tab) {
				tabs[i].setAttribute("aria-selected", "true");
				tabs[i].tabIndex = 0;
				if (panel) {
					panel.hidden = false;
				}
			} else {
				tabs[i].setAttribute("aria-selected", "false");
				tabs[i].tabIndex = -1;
				if (panel) {
					panel.hidden = true;
				}
			}
		}
	}

	function badge(kind, text) {
		var span = document.createElement("span");
		span.className = "badge " + kind;
		span.textContent = text;
		return span;
	}

	function renderStudents() {
		var bodyEl = document.querySelector("#student-table tbody");
		var select = document.getElementById("upload-student");
		var i;
		var student;
		var tr;
		var td;
		var button;
		var option;
		var initials;
		if (!bodyEl) {
			return;
		}
		bodyEl.textContent = "";
		if (select) {
			select.textContent = "";
		}
		if (!students.length) {
			tr = document.createElement("tr");
			tr.className = "is-note";
			td = document.createElement("td");
			td.colSpan = 5;
			td.textContent = signedIn ? "No students yet. Add one with the form above." : "Sign in to load students.";
			tr.appendChild(td);
			bodyEl.appendChild(tr);
			return;
		}
		for (i = 0; i < students.length; i += 1) {
			student = students[i];
			initials = String(i + 1);
			if (initials.length < 2) {
				initials = "0" + initials;
			}
			tr = document.createElement("tr");
			tr.setAttribute("data-id", student.id);
			td = document.createElement("td");
			td.appendChild(document.createElement("span"));
			td.firstChild.className = "avatar";
			td.firstChild.setAttribute("aria-hidden", "true");
			td.firstChild.textContent = initials;
			tr.appendChild(td);
			td = document.createElement("td");
			td.className = "student-name";
			td.textContent = student.name;
			tr.appendChild(td);
			td = document.createElement("td");
			td.className = "student-level";
			td.textContent = student.level || "";
			tr.appendChild(td);
			td = document.createElement("td");
			td.className = "student-consent";
			button = document.createElement("button");
			button.type = "button";
			button.className = "consent-open";
			button.appendChild(student.consent_status === "signed" ? badge("signed", "✓ signed") : badge("pending", "Consent pending"));
			button.setAttribute("aria-label", "Edit " + student.name + ", consent " + (student.consent_status === "signed" ? "signed" : "pending"));
			td.appendChild(button);
			tr.appendChild(td);
			td = document.createElement("td");
			td.className = "skip-export";
			button = document.createElement("button");
			button.type = "button";
			button.className = "open-profile";
			button.textContent = "Open profile";
			td.appendChild(button);
			tr.appendChild(td);
			bodyEl.appendChild(tr);
			if (select && student.consent_status === "signed") {
				option = document.createElement("option");
				option.value = student.id;
				option.textContent = student.name;
				select.appendChild(option);
			}
		}
	}

	function tagLine(tags) {
		if (!tags) {
			return "—";
		}
		return (tags.clear || 0) + " clear / " + (tags.hidden || 0) + " hidden / " + (tags.dropped || 0) + " dropped / " + (tags.eu || 0) + " eu";
	}

	function renderRecordings() {
		var bodyEl = document.querySelector("#recording-table tbody");
		var i;
		var row;
		var student;
		var tr;
		var td;
		var button;
		var locked;
		if (!bodyEl) {
			return;
		}
		bodyEl.textContent = "";
		if (!recordings.length) {
			tr = document.createElement("tr");
			tr.className = "is-note";
			td = document.createElement("td");
			td.colSpan = 6;
			td.textContent = signedIn ? "No recordings yet." : "Sign in to load recordings.";
			tr.appendChild(td);
			bodyEl.appendChild(tr);
			return;
		}
		for (i = 0; i < recordings.length; i += 1) {
			row = recordings[i];
			student = studentById(row.student_id);
			locked = !student || student.consent_status !== "signed";
			tr = document.createElement("tr");
			tr.className = locked ? "coding-row is-locked" : "coding-row";
			tr.setAttribute("data-id", row.id);
			tr.setAttribute("data-student", student ? student.name : "");
			td = document.createElement("td");
			button = document.createElement("button");
			button.type = "button";
			button.className = "row-open";
			button.textContent = student ? student.name : "Student";
			if (locked) {
				button.setAttribute("aria-disabled", "true");
				button.setAttribute("aria-label", (student ? student.name : "This student") + " cannot be coded because consent is pending");
			} else {
				button.setAttribute("aria-label", "Open coding for " + (student ? student.name : "student") + ", " + (row.task_name || ""));
			}
			td.appendChild(button);
			if (locked) {
				td.appendChild(document.createTextNode(" "));
				td.appendChild(badge("pending", "Consent pending"));
			}
			tr.appendChild(td);
			td = document.createElement("td");
			td.textContent = row.task_name || "";
			tr.appendChild(td);
			td = document.createElement("td");
			td.textContent = row.date || "";
			tr.appendChild(td);
			td = document.createElement("td");
			td.appendChild(row.status === "coded" ? badge("signed", "Coded") : badge("pending", "Pending"));
			tr.appendChild(td);
			td = document.createElement("td");
			td.textContent = row.tlu_score == null || row.tlu_score === "" ? "—" : Math.round(Number(row.tlu_score)) + "%";
			tr.appendChild(td);
			td = document.createElement("td");
			td.textContent = row.status === "coded" ? tagLine(row.sound_tags_json) : "—";
			tr.appendChild(td);
			bodyEl.appendChild(tr);
		}
	}

	function articleCard(article, saved) {
		var li = document.createElement("li");
		var title = document.createElement("h3");
		var meta = document.createElement("p");
		var abstract = document.createElement("p");
		var summary = document.createElement("p");
		var actions = document.createElement("div");
		var button = document.createElement("button");
		li.className = "result";
		title.textContent = article.title || "Untitled";
		meta.textContent = (article.authors || "Unknown authors") + (article.year ? " (" + article.year + ")" : "");
		abstract.textContent = article.abstract || "";
		actions.className = "actions-row";
		button.type = "button";
		if (saved) {
			li.appendChild(title);
			if (article.file_path && !article.authors && !article.year) {
				meta.textContent = "Uploaded PDF";
			}
			li.appendChild(meta);
			if (article.summary) {
				summary.textContent = article.summary;
				li.appendChild(summary);
			} else if (article.abstract) {
				li.appendChild(abstract);
			}
			if (article.file_path) {
				var download = document.createElement("button");
				download.type = "button";
				download.textContent = "Download";
				download.addEventListener("click", function () {
					downloadArticle(article);
				});
				actions.appendChild(download);
			}
			if (article.abstract || !article.file_path) {
				button.textContent = "Summarize";
				button.addEventListener("click", function () {
					summarize(article);
				});
				actions.appendChild(button);
			}
		} else {
			button.textContent = "Save to My Shelf";
			button.addEventListener("click", function () {
				saveArticle(article, button);
			});
			li.appendChild(title);
			li.appendChild(meta);
			li.appendChild(abstract);
		}
		if (!saved) {
			actions.appendChild(button);
		}
		li.appendChild(actions);
		return li;
	}

	function renderShelf() {
		var list = document.getElementById("shelf-list");
		var empty = document.getElementById("shelf-empty");
		var i;
		if (!list) {
			return;
		}
		list.textContent = "";
		if (empty) {
			empty.hidden = articles.length > 0;
		}
		for (i = 0; i < articles.length; i += 1) {
			list.appendChild(articleCard(articles[i], true));
		}
	}

	function renderSearch(results) {
		var list = document.getElementById("search-results");
		var i;
		if (!list) {
			return;
		}
		list.textContent = "";
		if (!results.length) {
			var li = document.createElement("li");
			li.textContent = "No articles found.";
			list.appendChild(li);
			return;
		}
		for (i = 0; i < results.length; i += 1) {
			list.appendChild(articleCard(results[i], false));
		}
	}

	function updateScholar(query) {
		var link = document.getElementById("scholar-link");
		if (link) {
			link.href = "https://scholar.google.com/scholar?q=" + encodeURIComponent(query || "");
		}
	}

	function soundTotals() {
		var totals = { clear: 0, hidden: 0, dropped: 0, eu: 0 };
		var i;
		var tags;
		for (i = 0; i < recordings.length; i += 1) {
			tags = recordings[i].sound_tags_json || {};
			totals.clear += Number(tags.clear || 0);
			totals.hidden += Number(tags.hidden || 0);
			totals.dropped += Number(tags.dropped || 0);
			totals.eu += Number(tags.eu || 0);
		}
		return totals;
	}

	function prePost() {
		var coded = [];
		var pre = [];
		var post = [];
		var i;
		var row;
		var name;
		function avg(list) {
			var sum = 0;
			var n = 0;
			var j;
			for (j = 0; j < list.length; j += 1) {
				if (list[j].tlu_score == null || list[j].tlu_score === "") {
					continue;
				}
				sum += Number(list[j].tlu_score);
				n += 1;
			}
			return n ? sum / n : null;
		}
		for (i = 0; i < recordings.length; i += 1) {
			row = recordings[i];
			if (row.tlu_score == null || row.tlu_score === "") {
				continue;
			}
			coded.push(row);
			name = row.task_name || "";
			if (/pre/i.test(name)) {
				pre.push(row);
			}
			if (/post/i.test(name)) {
				post.push(row);
			}
		}
		if (pre.length && post.length) {
			return { pre: avg(pre), post: avg(post) };
		}
		coded.sort(function (a, b) {
			return String(a.date || "").localeCompare(String(b.date || ""));
		});
		if (coded.length >= 2) {
			return { pre: Number(coded[0].tlu_score), post: Number(coded[coded.length - 1].tlu_score) };
		}
		if (coded.length === 1) {
			return { pre: Number(coded[0].tlu_score), post: null };
		}
		return { pre: null, post: null };
	}

	function renderStats() {
		var signed = 0;
		var pending = 0;
		var i;
		var scores;
		var tags;
		var total;
		var preEl = document.getElementById("bar-pre");
		var postEl = document.getElementById("bar-post");
		var pie = document.getElementById("sound-pie");
		var tluNote = document.getElementById("tlu-note");
		var soundNote = document.getElementById("sound-note");
		for (i = 0; i < students.length; i += 1) {
			if (students[i].consent_status === "signed") {
				signed += 1;
			}
		}
		for (i = 0; i < recordings.length; i += 1) {
			if (recordings[i].status !== "coded") {
				pending += 1;
			}
		}
		document.getElementById("stat-active").textContent = String(signed);
		document.getElementById("hint-active").textContent = signed + " with consent signed. " + (students.length - signed) + " still pending.";
		document.getElementById("stat-pending").textContent = String(pending);
		document.getElementById("hint-pending").textContent = pending ? pending + " recordings are waiting to be coded." : "No recordings are waiting.";
		document.getElementById("stat-articles").textContent = String(articles.length);
		document.getElementById("hint-articles").textContent = articles.length ? articles.length + " on My Shelf." : "My Shelf is empty.";
		scores = prePost();
		if (preEl && postEl) {
			if (scores.pre == null && scores.post == null) {
				preEl.style.height = "";
				postEl.style.height = "";
				if (tluNote) {
					tluNote.textContent = "Not enough coded recordings yet.";
				}
			} else {
				preEl.style.height = Math.max(8, scores.pre || 0) + "%";
				postEl.style.height = Math.max(8, scores.post || 0) + "%";
				preEl.textContent = "Pre " + (scores.pre == null ? "—" : Math.round(scores.pre) + "%");
				postEl.textContent = "Post " + (scores.post == null ? "—" : Math.round(scores.post) + "%");
				if (tluNote) {
					tluNote.textContent = "Average TLU from coded recordings. Task names with “pre” and “post” are used when both exist.";
				}
			}
		}
		tags = soundTotals();
		total = tags.clear + tags.hidden + tags.dropped + tags.eu;
		if (pie) {
			if (!total) {
				pie.style.background = "";
				if (soundNote) {
					soundNote.textContent = "Not enough sound tags yet.";
				}
			} else {
				var a = tags.clear / total * 100;
				var b = a + tags.hidden / total * 100;
				var c = b + tags.dropped / total * 100;
				pie.style.background = "conic-gradient(#10B981 0 " + a + "%, #F59E0B " + a + "% " + b + "%, #EF4444 " + b + "% " + c + "%, #3B82F6 " + c + "% 100%)";
				if (soundNote) {
					soundNote.textContent = tags.clear + " clear, " + tags.hidden + " hidden, " + tags.dropped + " dropped, " + tags.eu + " eu.";
				}
			}
		}
	}

	function applyFilter(query) {
		var q = String(query || "").toLowerCase().trim();
		var rows = document.querySelectorAll("#student-table tbody tr, #recording-table tbody tr, #shelf-list li");
		var i;
		for (i = 0; i < rows.length; i += 1) {
			if (rows[i].classList.contains("is-note")) {
				continue;
			}
			rows[i].hidden = q !== "" && rows[i].textContent.toLowerCase().indexOf(q) === -1;
		}
	}

	async function accessToken() {
		var session = await supabase.auth.getSession();
		if (!session.data.session) {
			throw new Error("Could not connect to Supabase, please try again");
		}
		return session.data.session.access_token;
	}

	async function api(path, options) {
		var token = await accessToken();
		var headers = { Authorization: "Bearer " + token };
		var body = options && options.body;
		if (options && options.json) {
			headers["Content-Type"] = "application/json";
			body = JSON.stringify(options.json);
		}
		var res = await fetch(path, {
			method: (options && options.method) || "GET",
			headers: headers,
			body: body
		});
		var payload = null;
		var contentType = res.headers.get("content-type") || "";
		if (contentType.indexOf("application/json") !== -1) {
			payload = await res.json();
		}
		if (!res.ok) {
			throw new Error((payload && payload.error) || "Request failed");
		}
		if (payload) {
			return payload;
		}
		return res.blob();
	}

	async function loadAll() {
		var studentRes = await supabase.from("students").select("*").order("created_at", { ascending: true });
		var recordingRes = await supabase.from("recordings").select("*").order("date", { ascending: false });
		var articleRes = await supabase.from("articles").select("*").order("created_at", { ascending: false });
		var settingsRes = await supabase.from("study_settings").select("closed").eq("id", 1).maybeSingle();
		if (studentRes.error || recordingRes.error || articleRes.error) {
			throw studentRes.error || recordingRes.error || articleRes.error;
		}
		students = studentRes.data || [];
		recordings = recordingRes.data || [];
		articles = articleRes.data || [];
		renderStudents();
		renderRecordings();
		renderShelf();
		renderStats();
		applyReadOnly(settingsRes.data ? !!settingsRes.data.closed : false);
		checkStorage();
	}

	async function checkStorage() {
		var banner = document.getElementById("storage-banner");
		var total = 0;
		var root;
		var i;
		var folder;
		var files;
		var j;
		if (!supabase || !banner) {
			return;
		}
		try {
			root = await supabase.storage.from("recordings").list("", { limit: 1000 });
			if (root.error) {
				throw root.error;
			}
			for (i = 0; i < (root.data || []).length; i += 1) {
				folder = root.data[i];
				if (folder.id) {
					total += (folder.metadata && folder.metadata.size) || 0;
					continue;
				}
				files = await supabase.storage.from("recordings").list(folder.name, { limit: 1000 });
				if (files.error) {
					throw files.error;
				}
				for (j = 0; j < (files.data || []).length; j += 1) {
					total += (files.data[j].metadata && files.data[j].metadata.size) || 0;
				}
			}
			banner.hidden = total < FREE_BYTES * 0.8;
		} catch (err) {
			console.error(err);
		}
	}

	async function compressToMp3(file) {
		var audioCtx = new AudioContext();
		var decoded = await audioCtx.decodeAudioData(await file.arrayBuffer());
		var length = Math.max(1, Math.ceil(decoded.duration * 16000));
		var offline = new OfflineAudioContext(1, length, 16000);
		var source = offline.createBufferSource();
		var mono = offline.createBuffer(1, decoded.length, decoded.sampleRate);
		var channel = mono.getChannelData(0);
		var i;
		var c;
		var sum;
		var rendered;
		var samples;
		var pcm;
		var encoder;
		var blocks = [];
		var blockSize = 1152;
		var chunk;
		var end;
		for (i = 0; i < decoded.length; i += 1) {
			sum = 0;
			for (c = 0; c < decoded.numberOfChannels; c += 1) {
				sum += decoded.getChannelData(c)[i];
			}
			channel[i] = sum / decoded.numberOfChannels;
		}
		source.buffer = mono;
		source.connect(offline.destination);
		source.start(0);
		rendered = await offline.startRendering();
		await audioCtx.close();
		samples = rendered.getChannelData(0);
		pcm = new Int16Array(samples.length);
		for (i = 0; i < samples.length; i += 1) {
			sum = Math.max(-1, Math.min(1, samples[i]));
			pcm[i] = sum < 0 ? sum * 0x8000 : sum * 0x7fff;
		}
		if (typeof lamejs === "undefined" || !lamejs.Mp3Encoder) {
			throw new Error("lamejs missing");
		}
		encoder = new lamejs.Mp3Encoder(1, 16000, 64);
		for (i = 0; i < pcm.length; i += blockSize) {
			chunk = encoder.encodeBuffer(pcm.subarray(i, i + blockSize));
			if (chunk.length) {
				blocks.push(chunk);
			}
		}
		end = encoder.flush();
		if (end.length) {
			blocks.push(end);
		}
		return new Blob(blocks, { type: "audio/mpeg" });
	}

	async function onPickedFile(file) {
		var hint = document.getElementById("drop-hint");
		var studentId = document.getElementById("upload-student") && document.getElementById("upload-student").value;
		var task = document.getElementById("upload-task") && document.getElementById("upload-task").value.trim();
		var path;
		var mp3;
		var stored;
		var form;
		var transcript;
		if (!file) {
			return;
		}
		if (!supabase) {
			report("Supabase", new Error("No client"));
			return;
		}
		if (!studentId || !task) {
			showMessage("Choose a student with signed consent and type a task name before uploading.");
			return;
		}
		if (file.size > MAX_BYTES) {
			showMessage("This file is larger than 25 MB. Choose a shorter recording.");
			if (fileInput) {
				fileInput.value = "";
			}
			return;
		}
		var step = "compress";
		try {
			if (hint) {
				hint.textContent = "Compressing…";
			}
			mp3 = await compressToMp3(file);
			step = "save";
			path = studentId + "/" + Date.now() + ".mp3";
			stored = await supabase.storage.from("recordings").upload(path, mp3, { contentType: "audio/mpeg" });
			if (stored.error) {
				throw stored.error;
			}
			stored = await supabase.from("recordings").insert({
				student_id: studentId,
				task_name: task,
				date: new Date().toISOString().slice(0, 10),
				audio_url: path,
				status: "pending"
			}).select().single();
			if (stored.error) {
				throw stored.error;
			}
			form = new FormData();
			form.append("audio", mp3, "recording.mp3");
			try {
				transcript = await api("/api/transcribe", { method: "POST", body: form });
			} catch (err) {
				transcript = null;
				report("AssemblyAI", err);
			}
			if (transcript) {
				stored = await supabase.from("recordings").update({ transcript_json: transcript }).eq("id", stored.data.id);
				if (stored.error) {
					throw stored.error;
				}
				showMessage("");
			}
			await loadAll();
		} catch (err) {
			if (step === "compress") {
				console.error(err);
				showMessage("This recording could not be compressed. Try a different audio file.");
			} else {
				report("Supabase", err);
			}
		} finally {
			if (hint) {
				hint.textContent = "or use Upload recording. Files over 25 MB are rejected. Audio is compressed before it is saved.";
			}
			if (fileInput) {
				fileInput.value = "";
			}
		}
	}

	function isPlaybackAnswer(value) {
		var i;
		for (i = 0; i < PLAYBACK_ANSWERS.length; i += 1) {
			if (PLAYBACK_ANSWERS[i] === value) {
				return true;
			}
		}
		return false;
	}

	function codedTargetWords(recording) {
		var tags = recording && recording.sound_tags_json;
		var words;
		var out = [];
		var i;
		if (!recording || recording.status !== "coded" || !recording.audio_url) {
			return [];
		}
		if (typeof tags === "string") {
			try {
				tags = JSON.parse(tags);
			} catch (err) {
				tags = null;
			}
		}
		words = tags && tags.words && tags.words.length ? tags.words : transcriptWords(recording);
		for (i = 0; i < words.length; i += 1) {
			if (isTarget(words[i] && words[i].word)) {
				out.push(words[i]);
			}
		}
		return out;
	}

	function buildClips(studentId, preferredRecordingId) {
		var clips = [];
		var seen = {};
		var ordered = [];
		var i;
		var j;
		var recording;
		var words;
		var word;
		var key;
		function add(item, audioPath, ownerId, sourceRecordingId) {
			if (String(ownerId) !== String(studentId) || !item || !audioPath || clips.length >= 3) {
				return;
			}
			if (!isTarget(item.word)) {
				return;
			}
			key = String(ownerId) + "|" + audioPath + "|" + (item.start_ms || 0) + "|" + (item.word || "");
			if (seen[key]) {
				return;
			}
			seen[key] = true;
			clips.push({
				path: audioPath,
				startMs: Number(item.start_ms || 0),
				word: item.word || "",
				studentId: ownerId,
				recordingId: sourceRecordingId
			});
		}
		for (i = 0; i < recordings.length; i += 1) {
			recording = recordings[i];
			if (String(recording.student_id) !== String(studentId) || recording.status !== "coded") {
				continue;
			}
			if (recording.id === preferredRecordingId) {
				ordered.unshift(recording);
			} else {
				ordered.push(recording);
			}
		}
		for (i = 0; i < ordered.length && clips.length < 3; i += 1) {
			recording = ordered[i];
			words = codedTargetWords(recording);
			for (j = 0; j < words.length && clips.length < 3; j += 1) {
				word = words[j];
				add(word, recording.audio_url, recording.student_id, recording.id);
			}
		}
		return clips.slice(0, 3);
	}

	function rememberCodedRecording(recordingId, studentId, words, path) {
		var i;
		var tags;
		for (i = 0; i < recordings.length; i += 1) {
			if (recordings[i].id !== recordingId) {
				continue;
			}
			recordings[i].status = "coded";
			if (!recordings[i].audio_url && path) {
				recordings[i].audio_url = path;
			}
			tags = recordings[i].sound_tags_json;
			if (typeof tags === "string") {
				try {
					tags = JSON.parse(tags);
				} catch (err) {
					tags = {};
				}
			}
			if (!tags || typeof tags !== "object") {
				tags = {};
			}
			tags.words = words;
			recordings[i].sound_tags_json = tags;
			return;
		}
		recordings.push({
			id: recordingId,
			student_id: studentId,
			status: "coded",
			audio_url: path,
			sound_tags_json: { words: words }
		});
	}

	function playbackSelection() {
		if (currentRecording && currentRecording.student_id) {
			return {
				studentId: currentRecording.student_id,
				recordingId: currentRecording.id
			};
		}
		if (playbackPlan && playbackPlan.studentId) {
			return {
				studentId: playbackPlan.studentId,
				recordingId: playbackPlan.recordingId
			};
		}
		return { studentId: "", recordingId: "" };
	}

	function startPlaybackSession() {
		var picked = playbackSelection();
		var student;
		var clips;
		var saveId;
		var clipIndex;
		if (!picked.studentId) {
			showMessage("Code a recording before starting playback.");
			return;
		}
		student = studentById(picked.studentId);
		if (!student || student.consent_status !== "signed") {
			showMessage("Consent pending. This student cannot start playback until consent is signed.");
			return;
		}
		clips = buildClips(picked.studentId, picked.recordingId);
		if (!clips.length) {
			showMessage("Code a recording before starting playback.");
			return;
		}
		saveId = "";
		for (clipIndex = 0; clipIndex < clips.length; clipIndex += 1) {
			if (clips[clipIndex].recordingId === picked.recordingId) {
				saveId = picked.recordingId;
				break;
			}
		}
		if (!saveId) {
			saveId = clips[0].recordingId;
		}
		playbackChoices = {};
		playbackPlan = {
			studentId: picked.studentId,
			recordingId: saveId,
			clips: clips
		};
		if (window.location.hash !== "#playback") {
			window.location.hash = "playback";
		} else {
			renderPlayback();
		}
	}

	function waveBars(seed) {
		var wave = document.createElement("div");
		var n;
		var bar;
		wave.className = "wave";
		wave.setAttribute("aria-hidden", "true");
		for (n = 0; n < 16; n += 1) {
			bar = document.createElement("span");
			bar.style.height = (18 + ((seed * (n + 3) * 17) % 72)) + "%";
			wave.appendChild(bar);
		}
		return wave;
	}

	function renderPlayback() {
		var root = document.getElementById("playback-clips");
		var clips = playbackPlan && playbackPlan.clips ? playbackPlan.clips : [];
		var i;
		var section;
		var title;
		var button;
		var icon;
		var hint;
		var field;
		var legend;
		var label;
		var input;
		var choices;
		var n;
		var submitBtn = document.getElementById("playback-submit");
		var thanks = document.getElementById("playback-thanks");
		if (!root) {
			return;
		}
		root.textContent = "";
		playbackChoices = {};
		if (thanks) {
			thanks.hidden = true;
		}
		if (!clips.length) {
			if (submitBtn) {
				submitBtn.hidden = true;
			}
			hint = document.createElement("p");
			hint.className = "empty";
			hint.textContent = "Code a recording, then start playback for that student. Only that student's clips are shown here.";
			root.appendChild(hint);
			return;
		}
		choices = PLAYBACK_ANSWERS;
		for (i = 0; i < clips.length; i += 1) {
			section = document.createElement("section");
			section.className = "clip";
			title = document.createElement("h2");
			title.id = "clip-" + (i + 1) + "-title";
			title.textContent = String(i + 1);
			section.setAttribute("aria-labelledby", title.id);
			button = document.createElement("button");
			button.type = "button";
			button.className = "play";
			button.setAttribute("data-path", clips[i].path || "");
			button.setAttribute("data-start", String(clips[i].startMs || 0));
			icon = document.createElement("span");
			icon.className = "icon solid fa-play";
			icon.setAttribute("aria-hidden", "true");
			button.appendChild(icon);
			button.appendChild(document.createTextNode(" Play clip " + (i + 1)));
			field = document.createElement("fieldset");
			field.className = "choices";
			legend = document.createElement("legend");
			legend.textContent = "Circle one for clip " + (i + 1);
			field.appendChild(legend);
			for (n = 0; n < choices.length; n += 1) {
				label = document.createElement("label");
				input = document.createElement("input");
				input.type = "radio";
				input.name = "clip" + (i + 1);
				input.value = choices[n];
				if (studyClosed) {
					input.disabled = true;
				}
				(function (clipNumber, choiceInput) {
					choiceInput.addEventListener("change", function () {
						if (isPlaybackAnswer(choiceInput.value)) {
							playbackChoices[clipNumber] = choiceInput.value;
						}
					});
				})(i + 1, input);
				label.appendChild(input);
				label.appendChild(document.createTextNode(" " + choices[n]));
				field.appendChild(label);
			}
			section.appendChild(title);
			section.appendChild(button);
			section.appendChild(waveBars(clips[i].startMs || (i + 1)));
			hint = document.createElement("p");
			hint.className = "hint";
			hint.textContent = "Audio clip " + (i + 1);
			section.appendChild(hint);
			section.appendChild(field);
			root.appendChild(section);
		}
		if (submitBtn) {
			submitBtn.hidden = false;
			submitBtn.disabled = !!studyClosed;
		}
	}

	async function submitPlayback() {
		var clips = playbackPlan && playbackPlan.clips ? playbackPlan.clips : [];
		var answers = [];
		var thanks = document.getElementById("playback-thanks");
		var submitBtn = document.getElementById("playback-submit");
		var i;
		var selected;
		if (!playbackPlan || !playbackPlan.recordingId || !clips.length) {
			if (thanks) {
				thanks.textContent = "Code a recording before starting playback.";
				thanks.hidden = false;
			}
			return;
		}
		for (i = 0; i < clips.length; i += 1) {
			selected = playbackChoices[i + 1];
			if (!isPlaybackAnswer(selected)) {
				if (thanks) {
					thanks.textContent = selected
						? "Choose one of these answers: I heard the /s/ clearly, It was hidden, or It was missing."
						: "Circle one choice for each clip before you submit.";
					thanks.hidden = false;
				}
				return;
			}
			if (clips[i].studentId && playbackPlan.studentId && String(clips[i].studentId) !== String(playbackPlan.studentId)) {
				if (thanks) {
					thanks.textContent = "Code a recording before starting playback.";
					thanks.hidden = false;
				}
				return;
			}
			answers.push({
				clip: i + 1,
				word: clips[i].word || "",
				choice: selected
			});
		}
		if (submitBtn) {
			submitBtn.disabled = true;
		}
		try {
			await api("/api/playback-submit", {
				method: "POST",
				json: {
					recordingId: playbackPlan.recordingId,
					choices: answers
				}
			});
			if (thanks) {
				thanks.textContent = "Thanks! Your answers were saved.";
				thanks.hidden = false;
			}
		} catch (err) {
			console.error(err);
			if (thanks) {
				thanks.textContent = playbackErrorText(err);
				thanks.hidden = false;
			}
		}
		if (submitBtn) {
			submitBtn.disabled = !!studyClosed;
		}
	}

	function playbackErrorText(err) {
		var text = err && err.message ? String(err.message) : "";
		if (!text || text === "Failed to fetch" || text === "Load failed" || text === "NetworkError when attempting to fetch resource." || text === "Request failed") {
			return "Could not save your answers, please try again";
		}
		return text;
	}

	function showAfterSave(studentId, path, savedWords, recordingId) {
		var bar = document.getElementById("after-coding");
		var table = document.getElementById("recording-table");
		rememberCodedRecording(recordingId, studentId, savedWords, path);
		playbackChoices = {};
		playbackPlan = {
			studentId: studentId,
			recordingId: recordingId,
			clips: buildClips(studentId, recordingId)
		};
		if (bar) {
			bar.hidden = false;
		}
		if (window.location.hash !== "#recordings") {
			window.location.hash = "recordings";
		}
		if (table) {
			table.scrollIntoView({ block: "start" });
		}
	}

	async function saveCoding() {
		var rows;
		var words = [];
		var counts;
		var tally;
		var i;
		var tlu;
		var sound;
		var result;
		var studentId;
		var path;
		if (!currentRecording || studyClosed) {
			return;
		}
		rows = codingRows();
		tally = rowCounts();
		if (!tally.total) {
			showMessage("There are no target words to save yet.");
			return;
		}
		for (i = 0; i < rows.length; i += 1) {
			if (rows[i].getAttribute("data-target") !== "yes") {
				continue;
			}
			tlu = rows[i].querySelector("[data-kind='tlu']");
			sound = rows[i].querySelector("[data-kind='sound']");
			if (!tlu || !sound || !tlu.value || !sound.value) {
				showMessage("Choose TLU and Sound for each yellow word.");
				return;
			}
			words.push({
				word: rows[i].getAttribute("data-word"),
				start_ms: Number(rows[i].getAttribute("data-start") || 0),
				end_ms: Number(rows[i].getAttribute("data-end") || 0),
				tlu: tlu.value,
				sound: sound.value
			});
		}
		counts = tally.counts;
		counts.words = words;
		studentId = currentRecording.student_id;
		path = currentRecording.audio_url;
		try {
			result = await supabase.from("recordings").update({
				tlu_score: tally.total ? Math.round((tally.correct / tally.total) * 100) : 0,
				sound_tags_json: counts,
				status: "coded"
			}).eq("id", currentRecording.id);
			if (result.error) {
				throw result.error;
			}
			showMessage("");
			closeCoding();
			showAfterSave(studentId, path, words, currentRecording.id);
			await loadAll();
		} catch (err) {
			report("Supabase", err);
		}
	}

	async function saveArticle(article, button) {
		var result;
		try {
			if (button) {
				button.disabled = true;
			}
			result = await supabase.from("articles").insert({
				title: article.title || "",
				authors: article.authors || "",
				year: article.year || null,
				abstract: article.abstract || "",
				url: article.url || ""
			});
			if (result.error) {
				throw result.error;
			}
			showMessage("");
			await loadAll();
			selectTab(document.getElementById("tab-shelf"));
		} catch (err) {
			if (button) {
				button.disabled = false;
			}
			report("Supabase", err);
		}
	}

	function articleStorageName(file) {
		var base = String(file.name || "article.pdf").split(/[/\\]/).pop();
		var clean = base.replace(/[^\w.\-]+/g, "_");
		if (!/\.pdf$/i.test(clean)) {
			clean += ".pdf";
		}
		if (clean === ".pdf") {
			clean = "article.pdf";
		}
		return Date.now() + "-" + clean;
	}

	async function fileIsPdf(file) {
		var type = file.type || "";
		var name = file.name || "";
		var buffer;
		var bytes;
		if (type && type !== "application/pdf" && type !== "application/x-pdf") {
			return false;
		}
		if (!/\.pdf$/i.test(name) && type !== "application/pdf" && type !== "application/x-pdf") {
			return false;
		}
		buffer = await file.slice(0, 5).arrayBuffer();
		bytes = new Uint8Array(buffer);
		return bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
	}

	async function uploadArticlePdf(file) {
		var uploadBtn = document.getElementById("upload-article-btn");
		var input = document.getElementById("article-pdf");
		var path;
		var uploaded;
		var inserted;
		if (!file) {
			return;
		}
		if (!(await fileIsPdf(file))) {
			showMessage("Only PDF files are allowed");
			if (input) {
				input.value = "";
			}
			return;
		}
		if (!supabase || !signedIn) {
			showMessage("Could not upload file, please try again");
			return;
		}
		path = articleStorageName(file);
		if (uploadBtn) {
			uploadBtn.disabled = true;
		}
		try {
			uploaded = await supabase.storage.from("articles").upload(path, file, {
				contentType: "application/pdf",
				upsert: false
			});
			if (uploaded.error) {
				throw uploaded.error;
			}
			inserted = await supabase.from("articles").insert({
				title: file.name || "article.pdf",
				file_path: path,
				my_notes: "",
				created_at: new Date().toISOString()
			}).select().single();
			if (inserted.error) {
				await supabase.storage.from("articles").remove([path]);
				throw inserted.error;
			}
			showMessage("");
			await loadAll();
			selectTab(document.getElementById("tab-shelf"));
		} catch (err) {
			console.error(err);
			showMessage("Could not upload file, please try again");
		}
		if (uploadBtn) {
			uploadBtn.disabled = false;
		}
		if (input) {
			input.value = "";
		}
	}

	async function downloadArticle(article) {
		var data;
		var link;
		if (!article || !article.id) {
			showMessage("Could not download file, please try again");
			return;
		}
		try {
			data = await api("/api/article-file?id=" + encodeURIComponent(article.id));
			link = document.createElement("a");
			link.href = data.url;
			link.target = "_blank";
			link.rel = "noopener noreferrer";
			link.download = data.title || article.title || "article.pdf";
			document.body.appendChild(link);
			link.click();
			link.remove();
			showMessage("");
		} catch (err) {
			console.error(err);
			showMessage("Could not download file, please try again");
		}
	}

	async function summarize(article) {
		var result;
		var saved;
		if (!article.abstract) {
			showMessage("This article has no abstract to summarize.");
			return;
		}
		try {
			result = await api("/api/summarize-article", { method: "POST", json: { abstract: article.abstract } });
			saved = await supabase.from("articles").update({ summary: result.summary }).eq("id", article.id);
			if (saved.error) {
				throw saved.error;
			}
			showMessage("");
			await loadAll();
			selectTab(document.getElementById("tab-shelf"));
		} catch (err) {
			report("OpenRouter", err);
		}
	}

	async function downloadExport(type, format) {
		var blob = await api("/api/export?type=" + encodeURIComponent(type) + "&format=" + encodeURIComponent(format));
		var url = URL.createObjectURL(blob);
		var link = document.createElement("a");
		link.href = url;
		link.download = "study-" + type + "." + (format === "docx" ? "docx" : "csv");
		document.body.appendChild(link);
		link.click();
		link.remove();
		URL.revokeObjectURL(url);
	}

	async function explain() {
		var scores = prePost();
		var box = document.getElementById("explain-text");
		var result;
		try {
			result = await api("/api/explain", {
				method: "POST",
				json: {
					pre_tlu: scores.pre,
					post_tlu: scores.post,
					sound_tags: soundTotals()
				}
			});
			if (box) {
				box.hidden = false;
				box.textContent = result.text || "";
			}
			showMessage("");
		} catch (err) {
			report("OpenRouter", err);
		}
	}

	async function playClip(button) {
		var path = button.getAttribute("data-path");
		var start = button.getAttribute("data-start");
		var url;
		var waveMedia;
		if (!path) {
			window.alert("Audio will be available once a recording is uploaded.");
			return;
		}
		waveMedia = codingMedia();
		clearCodingSlice();
		if (waveMedia && !waveMedia.paused) {
			waveMedia.pause();
		}
		try {
			url = await signedRecordingUrl(path);
			await playUrlSlice(url, start || 0);
		} catch (err) {
			report("Supabase", err);
		}
	}

	async function boot() {
		var configRes;
		var config;
		var lib;
		var session;
		try {
			configRes = await fetch("/api/public-config");
			if (!configRes.ok) {
				throw new Error("config " + configRes.status);
			}
			config = await configRes.json();
			lib = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm");
			supabase = lib.createClient(config.supabaseUrl, config.supabaseAnonKey);
			session = await supabase.auth.getSession();
			if (session.data.session) {
				setSignedIn(true);
				await loadAll();
				showMessage("");
			} else {
				setSignedIn(false);
				students = [];
				recordings = [];
				articles = [];
				renderStudents();
				renderRecordings();
				renderShelf();
				showMessage("Sign in to load students, recordings, and articles.");
			}
		} catch (err) {
			setSignedIn(false);
			students = [];
			recordings = [];
			renderStudents();
			renderRecordings();
			report("Supabase", err);
		}
	}

	var studentBody = document.querySelector("#student-table tbody");
	var recordingBody = document.querySelector("#recording-table tbody");
	if (studentBody) {
		studentBody.textContent = "";
	}
	if (recordingBody) {
		recordingBody.textContent = "";
	}

	if (menuToggle) {
		menuToggle.addEventListener("click", function () {
			var willOpen = !body.classList.contains("is-nav-open");
			setNavOpen(willOpen);
			if (willOpen) {
				var first = document.querySelector("#nav a");
				if (first) {
					first.focus();
				}
			}
		});
	}

	if (navBackdrop) {
		navBackdrop.addEventListener("click", closeNav);
	}

	Array.prototype.forEach.call(document.querySelectorAll("#nav a"), function (link) {
		link.addEventListener("click", closeNav);
	});

	if (settingsToggle && settingsMenu) {
		settingsToggle.addEventListener("click", function (event) {
			event.stopPropagation();
			var willOpen = settingsMenu.hidden;
			settingsMenu.hidden = !willOpen;
			settingsToggle.setAttribute("aria-expanded", willOpen ? "true" : "false");
		});
		settingsMenu.addEventListener("click", function (event) {
			var item = event.target.closest("button");
			var action;
			if (!item) {
				return;
			}
			action = item.getAttribute("data-action");
			closeSettings();
			if (action === "profile") {
				openAccount();
				return;
			}
			if (action === "privacy") {
				openPrivacy();
				return;
			}
			if (action === "sign-out") {
				if (!supabase || signOutItem.textContent === "Sign in") {
					openSignIn();
					return;
				}
				supabase.auth.signOut().then(function () {
					setSignedIn(false);
					students = [];
					recordings = [];
					articles = [];
					renderStudents();
					renderRecordings();
					renderShelf();
					renderStats();
					showMessage("Sign in to load students, recordings, and articles.");
				}).catch(function (err) {
					report("Supabase", err);
				});
			}
		});
	}

	var changePasswordBtn = document.getElementById("change-password-btn");
	var passwordForm = document.getElementById("password-form");
	var passwordCancel = document.getElementById("password-cancel");
	var accountClose = document.getElementById("account-close");
	var accountBackdrop = document.getElementById("account-backdrop");
	var privacyClose = document.getElementById("privacy-close");
	var privacyBackdrop = document.getElementById("privacy-backdrop");
	if (changePasswordBtn && passwordForm) {
		changePasswordBtn.addEventListener("click", function () {
			passwordForm.hidden = false;
			var field = document.getElementById("new-password");
			if (field) {
				field.focus();
			}
		});
	}
	if (passwordCancel) {
		passwordCancel.addEventListener("click", resetPasswordForm);
	}
	if (passwordForm) {
		passwordForm.addEventListener("submit", function (event) {
			var next = document.getElementById("new-password").value;
			var again = document.getElementById("confirm-password").value;
			var message = document.getElementById("password-message");
			var submitBtn = passwordForm.querySelector("button[type='submit']");
			event.preventDefault();
			function showPasswordMessage(text) {
				if (!message) {
					return;
				}
				message.hidden = false;
				message.textContent = text;
			}
			if (next.length < 6) {
				showPasswordMessage("Use at least 6 characters.");
				return;
			}
			if (next !== again) {
				showPasswordMessage("The two passwords do not match.");
				return;
			}
			if (!supabase || !signedIn) {
				showPasswordMessage("Could not connect to Supabase, please try again");
				return;
			}
			if (submitBtn) {
				submitBtn.disabled = true;
			}
			supabase.auth.updateUser({ password: next }).then(function (result) {
				if (result.error) {
					throw result.error;
				}
				passwordForm.reset();
				showPasswordMessage("Password updated.");
			}).catch(function (err) {
				console.error(err);
				showPasswordMessage("Could not update the password, please try again");
			}).then(function () {
				if (submitBtn) {
					submitBtn.disabled = false;
				}
			});
		});
	}
	if (accountClose) {
		accountClose.addEventListener("click", closeAccount);
	}
	if (accountBackdrop) {
		accountBackdrop.addEventListener("click", closeAccount);
	}
	if (privacyClose) {
		privacyClose.addEventListener("click", closePrivacy);
	}
	if (privacyBackdrop) {
		privacyBackdrop.addEventListener("click", closePrivacy);
	}

	document.addEventListener("click", function (event) {
		if (!settingsMenu || settingsMenu.hidden) {
			return;
		}
		if (settingsToggle && settingsToggle.contains(event.target)) {
			return;
		}
		if (!settingsMenu.contains(event.target)) {
			closeSettings();
		}
	});

	document.addEventListener("keydown", function (event) {
		if (event.key !== "Escape") {
			return;
		}
		if (signInRoot && !signInRoot.hidden) {
			closeSignIn();
			return;
		}
		if (accountRoot && !accountRoot.hidden) {
			closeAccount();
			return;
		}
		if (privacyRoot && !privacyRoot.hidden) {
			closePrivacy();
			return;
		}
		if (profileRoot && !profileRoot.hidden) {
			closeProfile();
			return;
		}
		if (settingsMenu && !settingsMenu.hidden) {
			closeSettings();
			if (settingsToggle) {
				settingsToggle.focus();
			}
			return;
		}
		if (body.classList.contains("is-nav-open")) {
			closeNav();
			if (menuToggle) {
				menuToggle.focus();
			}
		}
	});

	window.addEventListener("hashchange", syncPlayback);
	window.addEventListener("resize", function () {
		if (window.innerWidth > 900) {
			closeNav();
		}
	});
	syncPlayback();

	if (searchForm) {
		searchForm.addEventListener("submit", function (event) {
			event.preventDefault();
			applyFilter(document.getElementById("global-search").value);
		});
	}

	if (articleSearch) {
		var queryInput = document.getElementById("article-query");
		if (queryInput) {
			queryInput.addEventListener("input", function () {
				updateScholar(queryInput.value);
			});
		}
		articleSearch.addEventListener("submit", function (event) {
			var query = queryInput ? queryInput.value.trim() : "";
			event.preventDefault();
			updateScholar(query);
			api("/api/search-articles?q=" + encodeURIComponent(query)).then(function (data) {
				showMessage("");
				renderSearch(data.results || []);
			}).catch(function (err) {
				report("OpenAlex", err);
			});
		});
	}

	var uploadArticleBtn = document.getElementById("upload-article-btn");
	var articlePdfInput = document.getElementById("article-pdf");
	if (uploadArticleBtn && articlePdfInput) {
		uploadArticleBtn.addEventListener("click", function () {
			articlePdfInput.click();
		});
		articlePdfInput.addEventListener("change", function () {
			var file = articlePdfInput.files && articlePdfInput.files[0];
			uploadArticlePdf(file);
		});
	}

	if (studentBody) {
		studentBody.addEventListener("click", function (event) {
			var row = event.target.closest("tr");
			if (!row || !studentBody.contains(row) || !row.getAttribute("data-id")) {
				return;
			}
			openProfile(row);
		});
	}

	var profileForm = document.getElementById("profile-form");
	if (profileForm) {
		profileForm.addEventListener("submit", saveProfile);
	}

	if (profileClose) {
		profileClose.addEventListener("click", closeProfile);
	}
	if (profileBackdrop) {
		profileBackdrop.addEventListener("click", closeProfile);
	}

	function chooseFile() {
		if (fileInput) {
			fileInput.click();
		}
	}

	if (uploadBtn) {
		uploadBtn.addEventListener("click", chooseFile);
	}
	if (dropzone) {
		dropzone.addEventListener("click", chooseFile);
		dropzone.addEventListener("dragover", function (event) {
			event.preventDefault();
			dropzone.classList.add("is-drag");
		});
		dropzone.addEventListener("dragleave", function () {
			dropzone.classList.remove("is-drag");
		});
		dropzone.addEventListener("drop", function (event) {
			event.preventDefault();
			dropzone.classList.remove("is-drag");
			var file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
			onPickedFile(file);
		});
	}
	if (fileInput) {
		fileInput.addEventListener("change", function () {
			var file = fileInput.files && fileInput.files[0];
			onPickedFile(file);
		});
	}

	if (recordingBody) {
		recordingBody.addEventListener("click", function (event) {
			var row = event.target.closest("tr");
			if (!row || !recordingBody.contains(row) || row.classList.contains("is-note")) {
				return;
			}
			openCoding(row);
		});
	}

	if (codingClose) {
		codingClose.addEventListener("click", closeCoding);
	}
	if (codingSave) {
		codingSave.addEventListener("click", saveCoding);
	}
	if (codingForm) {
		codingForm.addEventListener("submit", function (event) {
			event.preventDefault();
		});
		codingForm.addEventListener("change", updateSummary);
		codingForm.addEventListener("click", function (event) {
			var slice = event.target.closest(".play-slice");
			if (!slice || !codingForm.contains(slice)) {
				return;
			}
			playHalfSecond(slice.getAttribute("data-start"));
		});
	}

	var afterBack = document.getElementById("after-back");
	var afterPlayback = document.getElementById("after-playback");
	if (afterBack) {
		afterBack.addEventListener("click", function () {
			closeCoding();
			if (window.location.hash !== "#recordings") {
				window.location.hash = "recordings";
			}
			var table = document.getElementById("recording-table");
			if (table) {
				table.scrollIntoView({ block: "start" });
			}
		});
	}
	if (afterPlayback) {
		afterPlayback.addEventListener("click", startPlaybackSession);
	}
	var startPlaybackBtn = document.getElementById("start-playback");
	if (startPlaybackBtn) {
		startPlaybackBtn.addEventListener("click", startPlaybackSession);
	}
	var playbackSubmit = document.getElementById("playback-submit");
	if (playbackSubmit) {
		playbackSubmit.addEventListener("click", function () {
			submitPlayback();
		});
	}

	var codingPauseBtn = document.getElementById("coding-pause");
	var codingStopBtn = document.getElementById("coding-stop");
	var clipPauseBtn = document.getElementById("clip-pause");
	var clipStopBtn = document.getElementById("clip-stop");
	if (codingPauseBtn) {
		codingPauseBtn.addEventListener("click", function () {
			var media = codingMedia() || (!codingWave ? playbackAudio : null);
			toggleMedia(media, clearCodingSlice);
			syncCodingTransport();
		});
	}
	if (codingStopBtn) {
		codingStopBtn.addEventListener("click", function () {
			var media = codingMedia() || (!codingWave ? playbackAudio : null);
			stopMedia(media, clearCodingSlice);
			syncCodingTransport();
		});
	}
	if (clipPauseBtn) {
		clipPauseBtn.addEventListener("click", function () {
			toggleMedia(playbackAudio, clearPlaybackTimer);
			syncClipTransport();
		});
	}
	if (clipStopBtn) {
		clipStopBtn.addEventListener("click", function () {
			stopMedia(playbackAudio, clearPlaybackTimer);
			syncClipTransport();
		});
	}

	Array.prototype.forEach.call(document.querySelectorAll(".tabs [role='tab']"), function (tab, index, tabs) {
		tab.addEventListener("click", function () {
			selectTab(tab);
		});
		tab.addEventListener("keydown", function (event) {
			var next = index;
			if (event.key === "ArrowRight") {
				next = (index + 1) % tabs.length;
			} else if (event.key === "ArrowLeft") {
				next = (index - 1 + tabs.length) % tabs.length;
			} else {
				return;
			}
			event.preventDefault();
			tabs[next].focus();
			selectTab(tabs[next]);
		});
	});

	if (explainBtn) {
		explainBtn.addEventListener("click", explain);
	}

	if (exportBtn) {
		exportBtn.addEventListener("click", function () {
			var type = document.getElementById("export-type").value;
			var format = document.getElementById("export-format").value;
			downloadExport(type, format).then(function () {
				showMessage("");
			}).catch(function (err) {
				report("Supabase", err);
			});
		});
	}

	if (closeStudyBtn) {
		closeStudyBtn.addEventListener("click", function () {
			if (!window.confirm("Close the study? This downloads an anonymized file and makes student answers read-only.")) {
				return;
			}
			downloadExport("tlu", "csv").then(function () {
				return api("/api/close-study", { method: "POST", json: {} });
			}).then(function (data) {
				applyReadOnly(true);
				var note = document.getElementById("retention-note");
				if (note) {
					note.hidden = false;
					note.textContent = data.reminder || note.textContent;
				}
				showMessage("");
			}).catch(function (err) {
				report("Supabase", err);
			});
		});
	}

	var addForm = document.getElementById("add-student-form");
	if (addForm) {
		addForm.addEventListener("submit", function (event) {
			var name = document.getElementById("new-name").value.trim();
			var file = document.getElementById("consent-file").files[0];
			event.preventDefault();
			if (studyClosed) {
				showMessage("This study is closed. Student-facing answers are read-only.");
				return;
			}
			if (!name) {
				showMessage("Type a student name first.");
				return;
			}
			supabase.from("students").insert({
				name: name,
				level: document.getElementById("new-level").value,
				parent_contact: document.getElementById("new-contact").value.trim(),
				consent_status: document.getElementById("new-consent").value
			}).select().single().then(function (result) {
				if (result.error) {
					throw result.error;
				}
				if (!file) {
					return result;
				}
				var path = result.data.id + "/" + file.name.replace(/[^\w.\-]+/g, "_");
				return supabase.storage.from("consent-forms").upload(path, file).then(function (uploaded) {
					if (uploaded.error) {
						throw uploaded.error;
					}
					return supabase.from("students").update({
						consent_url: path,
						consent_status: "signed"
					}).eq("id", result.data.id);
				});
			}).then(function (result) {
				if (result && result.error) {
					throw result.error;
				}
				addForm.reset();
				showMessage("");
				return loadAll();
			}).catch(function (err) {
				report("Supabase", err);
			});
		});
	}

	function bindSignIn() {
		signInRoot = document.getElementById("signin-root");
		signInForm = document.getElementById("signin-form");
		if (signInForm) {
			signInForm.addEventListener("submit", function (event) {
				event.preventDefault();
				var email = document.getElementById("signin-email").value.trim();
				var password = document.getElementById("signin-password").value;
				var errBox = document.getElementById("signin-error");
				if (!supabase) {
					if (errBox) {
						errBox.hidden = false;
						errBox.textContent = "Could not connect to Supabase, please try again";
					}
					report("Supabase", new Error("No client"));
					return;
				}
				supabase.auth.signInWithPassword({ email: email, password: password }).then(function (result) {
					if (result.error) {
						throw result.error;
					}
					closeSignIn();
					signInForm.reset();
					setSignedIn(true);
					return loadAll();
				}).then(function () {
					showMessage("");
				}).catch(function (err) {
					console.error(err);
					if (errBox) {
						errBox.hidden = false;
						errBox.textContent = "Could not connect to Supabase, please try again";
					}
				});
			});
		}
		var signInCancel = document.getElementById("signin-cancel");
		if (signInCancel) {
			signInCancel.addEventListener("click", closeSignIn);
		}
		var signInBackdrop = document.getElementById("signin-backdrop");
		if (signInBackdrop) {
			signInBackdrop.addEventListener("click", closeSignIn);
		}
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", bindSignIn);
	} else {
		bindSignIn();
	}

	var playbackPanel = document.getElementById("playback");
	if (playbackPanel) {
		playbackPanel.addEventListener("click", function (event) {
			var button = event.target.closest(".play");
			if (!button || !playbackPanel.contains(button)) {
				return;
			}
			playClip(button);
		});
	}

	boot();
})();
