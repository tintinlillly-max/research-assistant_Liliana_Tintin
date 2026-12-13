/*
	Research Assistant backend.
	Secret keys are read from ../.env.local. They are never sent to the browser,
	except the Supabase URL and anon key, which Supabase expects the browser to use.
	Row Level Security is what protects the data. See SECURITY.md.
*/
var path = require("path");
var express = require("express");
var cors = require("cors");
var multer = require("multer");
var JSZip = require("jszip");

require("dotenv").config({ path: path.join(__dirname, "..", ".env.local") });

var PORT = Number(process.env.PORT) || 3000;
var APP_ORIGIN = process.env.APP_ORIGIN || "http://localhost:3000";
var ROOT = path.join(__dirname, "..");
var MAX_AUDIO_BYTES = 25 * 1024 * 1024;
var ONE_GB = 1024 * 1024 * 1024;

var upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: MAX_AUDIO_BYTES }
});

var app = express();

app.use(cors({
	origin: function (origin, callback) {
		if (!origin || origin === APP_ORIGIN) {
			callback(null, true);
			return;
		}
		callback(new Error("Origin not allowed"));
	}
}));
app.use(express.json({ limit: "1mb" }));

app.use(function (req, res, next) {
	var pathName = decodeURIComponent(req.path).toLowerCase();
	if (
		pathName.indexOf(".env") !== -1 ||
		pathName.indexOf("/server") === 0 ||
		pathName.indexOf("/node_modules") === 0
	) {
		res.status(404).end();
		return;
	}
	next();
});

function friendly(res, service, err) {
	console.error(service, err);
	res.status(502).json({ error: "Could not connect to " + service + ", please try again" });
}

function isQuota(status, body) {
	var text = JSON.stringify(body || "").toLowerCase();
	if (status === 429 || status === 402) {
		return true;
	}
	return text.indexOf("quota") !== -1 ||
		text.indexOf("credit") !== -1 ||
		text.indexOf("rate limit") !== -1 ||
		text.indexOf("insufficient") !== -1 ||
		text.indexOf("billing") !== -1;
}

async function requireTeacher(req, res, next) {
	var header = req.headers.authorization || "";
	var token = header.replace(/^Bearer\s+/i, "");
	if (!token || !process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
		res.status(401).json({ error: "Could not connect to Supabase, please try again" });
		return;
	}
	try {
		var userRes = await fetch(process.env.SUPABASE_URL + "/auth/v1/user", {
			headers: {
				apikey: process.env.SUPABASE_ANON_KEY,
				Authorization: "Bearer " + token
			}
		});
		if (!userRes.ok) {
			console.error("Supabase auth", userRes.status);
			res.status(401).json({ error: "Could not connect to Supabase, please try again" });
			return;
		}
		req.teacher = await userRes.json();
		next();
	} catch (err) {
		friendly(res, "Supabase", err);
	}
}

function serviceHeaders() {
	return {
		apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
		Authorization: "Bearer " + process.env.SUPABASE_SERVICE_ROLE_KEY,
		"Content-Type": "application/json"
	};
}

async function restGet(table, query) {
	var url = process.env.SUPABASE_URL + "/rest/v1/" + table + (query || "");
	var res = await fetch(url, { headers: serviceHeaders() });
	if (!res.ok) {
		throw new Error(table + " " + res.status + " " + await res.text());
	}
	return res.json();
}

app.get("/api/public-config", function (req, res) {
	if (!process.env.SUPABASE_URL || !process.env.SUPABASE_ANON_KEY) {
		res.status(503).json({ error: "Could not connect to Supabase, please try again" });
		return;
	}
	res.json({
		supabaseUrl: process.env.SUPABASE_URL,
		supabaseAnonKey: process.env.SUPABASE_ANON_KEY
	});
});

function wordsFromAssembly(transcript) {
	var words = transcript.words || [];
	return {
		words: words.map(function (word) {
			return {
				word: word.text || word.word || "",
				start_ms: word.start,
				end_ms: word.end,
				confidence: word.confidence
			};
		})
	};
}

async function transcribeAssembly(buffer, mime) {
	var uploadRes = await fetch("https://api.assemblyai.com/v2/upload", {
		method: "POST",
		headers: {
			authorization: process.env.ASSEMBLYAI_API_KEY,
			"content-type": "application/octet-stream"
		},
		body: buffer
	});
	var uploadBody = await uploadRes.json().catch(function () { return {}; });
	if (!uploadRes.ok) {
		var uploadErr = new Error(uploadBody.error || "upload failed");
		uploadErr.status = uploadRes.status;
		uploadErr.body = uploadBody;
		throw uploadErr;
	}
	var jobRes = await fetch("https://api.assemblyai.com/v2/transcript", {
		method: "POST",
		headers: {
			authorization: process.env.ASSEMBLYAI_API_KEY,
			"content-type": "application/json"
		},
		body: JSON.stringify({
			audio_url: uploadBody.upload_url,
			speech_models: ["universal-2"]
		})
	});
	var job = await jobRes.json().catch(function () { return {}; });
	if (!jobRes.ok) {
		var jobErr = new Error(job.error || "transcript failed");
		jobErr.status = jobRes.status;
		jobErr.body = job;
		throw jobErr;
	}
	var started = Date.now();
	while (Date.now() - started < 120000) {
		await new Promise(function (resolve) { setTimeout(resolve, 3000); });
		var pollRes = await fetch("https://api.assemblyai.com/v2/transcript/" + job.id, {
			headers: { authorization: process.env.ASSEMBLYAI_API_KEY }
		});
		var poll = await pollRes.json();
		if (poll.status === "completed") {
			return wordsFromAssembly(poll);
		}
		if (poll.status === "error") {
			var pollErr = new Error(poll.error || "transcript error");
			pollErr.status = pollRes.status;
			pollErr.body = poll;
			throw pollErr;
		}
	}
	throw new Error("AssemblyAI timed out");
}

async function transcribeWhisper(buffer, originalName) {
	var form = new FormData();
	var type = "audio/mpeg";
	form.append("file", new Blob([buffer], { type: type }), originalName || "audio.mp3");
	form.append("model", process.env.WHISPER_MODEL || "whisper-1");
	form.append("response_format", "verbose_json");
	form.append("timestamp_granularities[]", "word");
	var res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
		method: "POST",
		headers: { Authorization: "Bearer " + process.env.OPENAI_API_KEY },
		body: form
	});
	var body = await res.json().catch(function () { return {}; });
	if (!res.ok) {
		var err = new Error((body.error && body.error.message) || "whisper failed");
		err.status = res.status;
		err.body = body;
		throw err;
	}
	var words = body.words || [];
	return {
		words: words.map(function (word) {
			return {
				word: word.word || "",
				start_ms: Math.round((word.start || 0) * 1000),
				end_ms: Math.round((word.end || 0) * 1000),
				confidence: word.confidence == null ? null : word.confidence
			};
		})
	};
}

app.post("/api/transcribe", requireTeacher, upload.single("audio"), async function (req, res) {
	if (!req.file) {
		res.status(400).json({ error: "Could not connect to AssemblyAI, please try again" });
		return;
	}
	var assemblyError = null;
	if (process.env.ASSEMBLYAI_API_KEY) {
		try {
			var fromAssembly = await transcribeAssembly(req.file.buffer, req.file.mimetype);
			res.json(fromAssembly);
			return;
		} catch (err) {
			assemblyError = err;
			console.error("AssemblyAI", err);
			if (!isQuota(err.status, err.body)) {
				friendly(res, "AssemblyAI", err);
				return;
			}
		}
	}
	if (!process.env.OPENAI_API_KEY) {
		friendly(res, assemblyError ? "Whisper" : "AssemblyAI", assemblyError || new Error("No speech key is configured"));
		return;
	}
	try {
		var fromWhisper = await transcribeWhisper(req.file.buffer, req.file.originalname);
		res.json(fromWhisper);
	} catch (err) {
		friendly(res, "Whisper", err);
	}
});

function limitWords(text, max) {
	var words = String(text || "").trim().split(/\s+/).filter(Boolean);
	if (words.length <= max) {
		return words.join(" ");
	}
	return words.slice(0, max).join(" ");
}

async function chat(url, key, model, messages, extraHeaders) {
	var headers = Object.assign({
		Authorization: "Bearer " + key,
		"Content-Type": "application/json"
	}, extraHeaders || {});
	var res = await fetch(url, {
		method: "POST",
		headers: headers,
		body: JSON.stringify({
			model: model,
			temperature: 0.3,
			messages: messages
		})
	});
	var body = await res.json().catch(function () { return {}; });
	if (!res.ok) {
		var err = new Error((body.error && (body.error.message || body.error)) || res.statusText);
		err.status = res.status;
		err.body = body;
		throw err;
	}
	var choice = body.choices && body.choices[0] && body.choices[0].message;
	return choice ? choice.content : "";
}

async function complete(messages) {
	var openRouterError = null;
	if (process.env.OPENROUTER_API_KEY) {
		try {
			return await chat(
				"https://openrouter.ai/api/v1/chat/completions",
				process.env.OPENROUTER_API_KEY,
				process.env.OPENROUTER_MODEL || "meta-llama/llama-3.3-70b-instruct:free",
				messages,
				{ "HTTP-Referer": APP_ORIGIN, "X-Title": "Research Assistant" }
			);
		} catch (err) {
			openRouterError = err;
			console.error("OpenRouter", err);
		}
	}
	if (!process.env.GROQ_API_KEY) {
		throw openRouterError || new Error("No language-model key is configured");
	}
	return chat(
		"https://api.groq.com/openai/v1/chat/completions",
		process.env.GROQ_API_KEY,
		process.env.GROQ_MODEL || "openai/gpt-oss-120b",
		messages
	);
}

app.post("/api/explain", requireTeacher, async function (req, res) {
	var data = req.body || {};
	var messages = [
		{
			role: "system",
			content: "You explain a small pronunciation study to one teacher. Write one paragraph of at most 120 words, in plain English. Say what improved and what did not. Use only the numbers you are given. If a number is missing, say that it is not available yet."
		},
		{
			role: "user",
			content: JSON.stringify({
				pre_tlu: data.pre_tlu,
				post_tlu: data.post_tlu,
				sound_tags: data.sound_tags || {}
			})
		}
	];
	try {
		var text = limitWords(await complete(messages), 120);
		res.json({ text: text });
	} catch (err) {
		friendly(res, "OpenRouter", err);
	}
});

app.post("/api/summarize-article", requireTeacher, async function (req, res) {
	var abstract = (req.body && req.body.abstract) || "";
	var messages = [
		{
			role: "system",
			content: "Summarize the abstract in exactly 3 sentences of plain English. Do not add a title or a list."
		},
		{ role: "user", content: String(abstract).slice(0, 6000) }
	];
	try {
		var text = await complete(messages);
		res.json({ summary: text });
	} catch (err) {
		friendly(res, "OpenRouter", err);
	}
});

function abstractFromInverted(index) {
	if (!index || typeof index !== "object") {
		return "";
	}
	var pairs = [];
	Object.keys(index).forEach(function (word) {
		(index[word] || []).forEach(function (pos) {
			pairs.push([pos, word]);
		});
	});
	pairs.sort(function (a, b) { return a[0] - b[0]; });
	return pairs.map(function (pair) { return pair[1]; }).join(" ");
}

function mapOpenAlex(work) {
	var authors = (work.authorships || []).map(function (item) {
		return item.author && item.author.display_name;
	}).filter(Boolean).join(", ");
	var location = work.primary_location || {};
	return {
		title: work.display_name || work.title || "",
		authors: authors,
		year: work.publication_year || null,
		abstract: work.abstract || abstractFromInverted(work.abstract_inverted_index),
		url: location.landing_page_url || (work.doi ? "https://doi.org/" + String(work.doi).replace(/^https?:\/\/doi.org\//, "") : work.id || "")
	};
}

async function searchOpenAlex(query) {
	var mailto = process.env.OPENALEX_MAILTO ? "&mailto=" + encodeURIComponent(process.env.OPENALEX_MAILTO) : "";
	var url = "https://api.openalex.org/works?search=" + encodeURIComponent(query) + "&per-page=8" + mailto;
	var res = await fetch(url, { headers: { Accept: "application/json" } });
	if (!res.ok) {
		throw new Error("OpenAlex " + res.status);
	}
	var body = await res.json();
	return (body.results || []).map(mapOpenAlex);
}

async function searchSemanticScholar(query) {
	var headers = { Accept: "application/json" };
	if (process.env.SEMANTIC_SCHOLAR_API_KEY) {
		headers["x-api-key"] = process.env.SEMANTIC_SCHOLAR_API_KEY;
	}
	var url = "https://api.semanticscholar.org/graph/v1/paper/search?query=" +
		encodeURIComponent(query) + "&limit=8&fields=title,authors,year,abstract,url";
	var res = await fetch(url, { headers: headers });
	if (!res.ok) {
		throw new Error("Semantic Scholar " + res.status);
	}
	var body = await res.json();
	return (body.data || []).map(function (paper) {
		return {
			title: paper.title || "",
			authors: (paper.authors || []).map(function (author) { return author.name; }).filter(Boolean).join(", "),
			year: paper.year || null,
			abstract: paper.abstract || "",
			url: paper.url || ""
		};
	});
}

app.get("/api/search-articles", requireTeacher, async function (req, res) {
	var query = String(req.query.q || "").trim();
	if (!query) {
		res.json({ results: [] });
		return;
	}
	try {
		var results = await searchOpenAlex(query);
		res.json({ results: results, source: "openalex" });
	} catch (openAlexError) {
		console.error("OpenAlex", openAlexError);
		try {
			var fallback = await searchSemanticScholar(query);
			res.json({ results: fallback, source: "semantic-scholar" });
		} catch (err) {
			friendly(res, "OpenAlex", err);
		}
	}
});

function anonymize(students) {
	var sorted = students.slice().sort(function (a, b) {
		var time = String(a.created_at || "").localeCompare(String(b.created_at || ""));
		if (time !== 0) {
			return time;
		}
		return String(a.id).localeCompare(String(b.id));
	});
	var map = {};
	sorted.forEach(function (student, index) {
		var code = String(index + 1);
		if (code.length < 2) {
			code = "0" + code;
		}
		map[student.id] = "S" + code;
	});
	return map;
}

function csvCell(value) {
	var clean = value == null ? "" : String(value);
	if (/[",\r\n]/.test(clean)) {
		return "\"" + clean.replace(/"/g, "\"\"") + "\"";
	}
	return clean;
}

function toCsv(rows) {
	return "\uFEFF" + rows.map(function (row) {
		return row.map(csvCell).join(",");
	}).join("\r\n");
}

function xmlEscape(value) {
	return String(value == null ? "" : value)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;");
}

async function toDocx(title, rows) {
	var lines = rows.map(function (row) {
		return "<w:p><w:r><w:t xml:space=\"preserve\">" + xmlEscape(row.join(" | ")) + "</w:t></w:r></w:p>";
	}).join("");
	var documentXml = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>" +
		"<w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\">" +
		"<w:body><w:p><w:r><w:t>" + xmlEscape(title) + "</w:t></w:r></w:p>" + lines +
		"<w:sectPr><w:pgSz w:w=\"12240\" w:h=\"15840\"/></w:sectPr></w:body></w:document>";
	var zip = new JSZip();
	zip.file("[Content_Types].xml", "<?xml version=\"1.0\" encoding=\"UTF-8\"?>" +
		"<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">" +
		"<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>" +
		"<Default Extension=\"xml\" ContentType=\"application/xml\"/>" +
		"<Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/>" +
		"</Types>");
	zip.folder("_rels").file(".rels", "<?xml version=\"1.0\" encoding=\"UTF-8\"?>" +
		"<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" +
		"<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/>" +
		"</Relationships>");
	zip.folder("word").file("document.xml", documentXml);
	return zip.generateAsync({ type: "nodebuffer" });
}

function safeArticlePath(value) {
	var path = String(value || "");
	if (!path || path.indexOf("..") !== -1 || path.indexOf("\\") !== -1 || path.charAt(0) === "/") {
		return "";
	}
	return path;
}

app.get("/api/article-file", requireTeacher, async function (req, res) {
	var id = String(req.query.id || "");
	var rows;
	var article;
	var filePath;
	var encoded;
	var signRes;
	var body;
	var signedPath;
	var url;
	if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
		res.status(400).json({ error: "Could not download file, please try again" });
		return;
	}
	if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
		friendly(res, "Supabase", new Error("Missing service role key"));
		return;
	}
	try {
		rows = await restGet("articles", "?id=eq." + id + "&select=id,title,file_path");
		article = rows && rows[0];
		filePath = article && safeArticlePath(article.file_path);
		if (!filePath) {
			res.status(404).json({ error: "Could not download file, please try again" });
			return;
		}
		encoded = filePath.split("/").map(encodeURIComponent).join("/");
		signRes = await fetch(process.env.SUPABASE_URL + "/storage/v1/object/sign/articles/" + encoded, {
			method: "POST",
			headers: serviceHeaders(),
			body: JSON.stringify({ expiresIn: 3600 })
		});
		body = await signRes.json().catch(function () { return {}; });
		if (!signRes.ok) {
			throw new Error(body.message || body.error || "sign failed");
		}
		signedPath = body.signedURL || body.signedUrl || "";
		if (!signedPath) {
			throw new Error("No signed url");
		}
		if (signedPath.indexOf("http") === 0) {
			url = signedPath;
		} else if (signedPath.charAt(0) === "/") {
			url = process.env.SUPABASE_URL + "/storage/v1" + signedPath;
		} else {
			url = process.env.SUPABASE_URL + "/storage/v1/" + signedPath;
		}
		res.json({ url: url, title: article.title || "article.pdf" });
	} catch (err) {
		friendly(res, "Supabase", err);
	}
});

app.get("/api/export", requireTeacher, async function (req, res) {
	var type = String(req.query.type || "tlu");
	var format = String(req.query.format || "csv");
	if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
		friendly(res, "Supabase", new Error("Missing service role key"));
		return;
	}
	try {
		var students = await restGet("students", "?select=id,level,created_at&order=created_at.asc");
		var codes = anonymize(students);
		var levelById = {};
		students.forEach(function (student) {
			levelById[student.id] = student.level || "";
		});
		var rows;
		var filename = "study-" + type;
		if (type === "articles") {
			var articles = await restGet("articles", "?select=title,authors,year,url&order=year.desc");
			rows = [["title", "authors", "year", "url"]].concat(articles.map(function (article) {
				return [article.title, article.authors, article.year, article.url];
			}));
		} else {
			var recordings = await restGet("recordings", "?select=student_id,task_name,date,tlu_score,sound_tags_json,status&order=date.asc");
			if (type === "sound") {
				rows = [["code", "level", "task", "date", "clear", "hidden", "dropped", "eu"]];
				recordings.forEach(function (row) {
					var tags = row.sound_tags_json || {};
					rows.push([
						codes[row.student_id] || "S00",
						levelById[row.student_id] || "",
						row.task_name,
						row.date,
						tags.clear || 0,
						tags.hidden || 0,
						tags.dropped || 0,
						tags.eu || 0
					]);
				});
			} else {
				rows = [["code", "level", "task", "date", "tlu_score", "status"]];
				recordings.forEach(function (row) {
					rows.push([
						codes[row.student_id] || "S00",
						levelById[row.student_id] || "",
						row.task_name,
						row.date,
						row.tlu_score,
						row.status
					]);
				});
			}
		}
		if (format === "docx") {
			var docx = await toDocx("Research Assistant export (" + type + ")", rows);
			res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
			res.setHeader("Content-Disposition", "attachment; filename=\"" + filename + ".docx\"");
			res.send(docx);
			return;
		}
		res.setHeader("Content-Type", "text/csv; charset=utf-8");
		res.setHeader("Content-Disposition", "attachment; filename=\"" + filename + ".csv\"");
		res.send(toCsv(rows));
	} catch (err) {
		friendly(res, "Supabase", err);
	}
});

var PLAYBACK_ANSWERS = {
	"I heard the /s/ clearly": 1,
	"It was hidden": 1,
	"It was missing": 1
};

app.post("/api/playback-submit", requireTeacher, async function (req, res) {
	var recordingId = String((req.body && req.body.recordingId) || "");
	var choices = req.body && req.body.choices;
	var rows;
	var recording;
	var students;
	var cleaned = [];
	var i;
	var item;
	var response;
	if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(recordingId)) {
		res.status(400).json({ error: "Code a recording before starting playback." });
		return;
	}
	if (!Array.isArray(choices) || !choices.length || choices.length > 3) {
		res.status(400).json({ error: "Circle one choice for each clip before you submit." });
		return;
	}
	for (i = 0; i < choices.length; i += 1) {
		item = choices[i] || {};
		if (typeof item.choice !== "string" || !PLAYBACK_ANSWERS[item.choice]) {
			res.status(400).json({ error: "Choose one of these answers: I heard the /s/ clearly, It was hidden, or It was missing." });
			return;
		}
		cleaned.push({
			clip: i + 1,
			word: String(item.word || "").slice(0, 80),
			choice: item.choice
		});
	}
	if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
		friendly(res, "Supabase", new Error("Missing service role key"));
		return;
	}
	try {
		rows = await restGet("recordings", "?id=eq." + recordingId + "&select=id,student_id");
		recording = rows && rows[0];
		if (!recording) {
			res.status(404).json({ error: "Code a recording before starting playback." });
			return;
		}
		students = await restGet("students", "?id=eq." + recording.student_id + "&select=consent_status");
		if (!students[0] || students[0].consent_status !== "signed") {
			res.status(403).json({ error: "Consent is not signed. Playback answers were not saved." });
			return;
		}
		response = await fetch(process.env.SUPABASE_URL + "/rest/v1/recordings?id=eq." + recordingId, {
			method: "PATCH",
			headers: Object.assign({ Prefer: "return=minimal" }, serviceHeaders()),
			body: JSON.stringify({
				playback_choice: JSON.stringify(cleaned),
				playback_submitted_at: new Date().toISOString()
			})
		});
		if (!response.ok) {
			throw new Error("recordings " + response.status);
		}
		res.json({ saved: true });
	} catch (err) {
		friendly(res, "Supabase", err);
	}
});

app.post("/api/close-study", requireTeacher, async function (req, res) {
	if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
		friendly(res, "Supabase", new Error("Missing service role key"));
		return;
	}
	try {
		var response = await fetch(process.env.SUPABASE_URL + "/rest/v1/study_settings?id=eq.1", {
			method: "PATCH",
			headers: Object.assign({ Prefer: "return=representation" }, serviceHeaders()),
			body: JSON.stringify({ closed: true, closed_at: new Date().toISOString() })
		});
		if (!response.ok) {
			throw new Error(await response.text());
		}
		res.json({
			closed: true,
			reminder: "Keep the study files for 3 years, then delete them. Real student names stay only in the private Supabase table. They are not included in the export."
		});
	} catch (err) {
		friendly(res, "Supabase", err);
	}
});

app.use(function (err, req, res, next) {
	if (err && err.code === "LIMIT_FILE_SIZE") {
		res.status(413).json({ error: "This file is larger than 25 MB. Choose a shorter recording." });
		return;
	}
	if (err && err.message === "Origin not allowed") {
		res.status(403).json({ error: "Could not connect to Supabase, please try again" });
		return;
	}
	if (err) {
		friendly(res, "Supabase", err);
		return;
	}
	next();
});

app.use(express.static(ROOT, { dotfiles: "deny", index: "index.html" }));

app.listen(PORT, function () {
	console.log("Research Assistant is at " + APP_ORIGIN);
	["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "ASSEMBLYAI_API_KEY", "OPENAI_API_KEY", "OPENROUTER_API_KEY", "GROQ_API_KEY"].forEach(function (name) {
		if (!process.env[name]) {
			console.warn("Missing " + name + " in .env.local");
		}
	});
});

module.exports = { ONE_GB: ONE_GB };
