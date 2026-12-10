# BriefReady

**Zero-assumption project brief engine: turning vague client requests into verified scope.**

[![Live Demo](https://img.shields.io/badge/Live_Demo-Render-10B981?style=for-the-badge)](https://brief-ready-ai-version-2.onrender.com/)
[![Team](https://img.shields.io/badge/Team-404Decode-2563EB?style=for-the-badge)](#team--404decode)
[![AI](https://img.shields.io/badge/Powered_By-Google_Gemini-8E75B2?style=for-the-badge)](#architecture--anti-hallucination-pipeline)

**BriefReady** converts messy, incomplete client messages—such as *"Build a modern website quickly"*—into structured, editable project briefs without inventing missing details. Every requirement is audited against the client's original wording so builders and clients align before quoting or writing code.

---

## Live Deployment

- **Working Product:** [https://brief-ready-ai-version-2.onrender.com/](https://brief-ready-ai-version-2.onrender.com/)
- **Source Repository:** [https://github.com/PriyabrataSahoo206/Brief-Ready-AI-Version-2-](https://github.com/PriyabrataSahoo206/Brief-Ready-AI-Version-2-)

*(Note: Hosted on Render's free tier—initial wake-up after inactivity may take 30–50 seconds.)*

---

## Why BriefReady?

Freelancers, student developers, and small agencies lose hours to scope creep because client messages routinely omit page counts, core features, content ownership, and concrete deadlines. Standard AI chatbots make this worse by silently guessing plausible details and presenting them as requirements.

**BriefReady enforces a strict zero-assumption rule:** if a requirement is not explicitly supported by a verbatim quote in the client's request, it is never invented—it is marked **`To be confirmed`** and turned into a prioritized clarification question.

---

## Completed Features (Round 2 Build)

- **Side-by-Side Source & Audit Workspace:** Displays the original client request alongside extracted scope with inline verbatim quote verification.
- **Tri-State Requirement Classification (`Confirmed` / `Unclear` / `Missing`):** Audits every detail in the request and classifies what is verified, what is ambiguous, and what is absent.
- **Anti-Hallucination Substring Guardrail:** Deterministic TypeScript validation checks every `Confirmed` or `Unclear` quote against the exact raw input string—automatically demoting unverified claims to `To be confirmed`.
- **Vague-Term Scoping Detector:** Flags subjective phrasing (e.g., `"modern"`, `"quickly"`, `"simple"`, `"ASAP"`) with exact quotes and explains why each blocks accurate estimation.
- **Editable Project Brief & Deliverables Checklist:** Generates a clean, structured brief and actionable deliverables checklist populated strictly from confirmed facts, with full manual edit controls.
- **Prioritized Client Clarification Engine:** Ranks blocking questions first (`Scope` → `Timeline` → `Budget` → `Content`) so users can copy and send one clear follow-up message.
- **Incremental `v1 → v2` Reply Merge & Diff View:** Paste a client's reply to re-run analysis, resolve `To be confirmed` fields, and inspect a clear diff of newly confirmed requirements.
- **Email OTP Workspace Persistence:** Lightweight Email OTP login and persistent JSON session storage (`data/briefready.json`) for managing multiple client briefs.

---

## Architecture & Anti-Hallucination Pipeline

```text
[Raw Client Request]
        │
        ▼
[Gemini Structured JSON Extraction] ──► Extracts { item, status, verbatim_quote, risk_reason }
        │
        ▼
[Deterministic Substring Validator] ──► Verifies verbatim_quote exists in raw input;
        │                               demotes unquoted claims to "To be confirmed"
        ▼
[Vague-Term Lexicon Scanner]       ──► Flags subjective qualifiers blocking estimation
        │
        ▼
[Human-in-the-Loop Workspace]      ──► Edit brief, copy questions, or paste reply for v1 → v2 diff
