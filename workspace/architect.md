# Online Math Tutor - Architecture

## 1. Objectives
- Deliver adaptive math tutoring for K-12 and early college levels.
- Support step-by-step problem solving with AI guidance and guardrails.
- Provide teacher/parent visibility into learner progress.
- Handle synchronous sessions (chat/whiteboard) and async homework help.

## 2. High-Level Architecture

```text
[Web App / Mobile App]
          |
      [API Gateway]
          |
  +-------+------------------------------+
  |                                      |
[Auth Service]                     [Tutor Platform API]
                                         |
         +-------------------------------+-------------------------------+
         |               |                |               |              |
 [User/Profile Svc] [Content Svc] [Session Svc] [Assessment Svc] [Analytics Svc]
         |               |                |               |              |
         +---------------+----------------+---------------+--------------+
                                         |
                                 [Event Bus / Queue]
                                         |
                           [AI Orchestrator + Tooling Layer]
                                         |
                 +-----------------------+-----------------------+
                 |                                               |
            [LLM Provider]                             [Math Engine/CAS]

Storage:
- PostgreSQL (OLTP data)
- Redis (cache/session/state)
- Object Storage (files, worksheets, whiteboard snapshots)
- Data Warehouse (analytics/reporting)
```

## 3. Client Applications
- Web app (React/Next.js): student, tutor, teacher, parent dashboards.
- Mobile app (React Native/Flutter): chat, homework capture, notifications.
- Real-time whiteboard and chat: WebSocket/WebRTC channel.

Core UI modules:
- Problem workspace: equation editor (LaTeX), graphing, drawing canvas.
- AI tutor chat: hint mode, step verification, explain-like-I'm-12 mode.
- Learning path: daily goals, mastery map, assignment queue.

## 4. Backend Services

### 4.1 API Gateway
- Single entry point for REST/GraphQL.
- Request auth validation, rate limiting, routing, request tracing.

### 4.2 Auth Service
- Email/password + OAuth + optional SSO for schools.
- JWT access token + refresh token rotation.
- RBAC roles: `student`, `tutor`, `teacher`, `parent`, `admin`.

### 4.3 Tutor Platform API
Facade layer coordinating domain services.
- Aggregates learner context, content, and session state.
- Calls AI orchestrator with policy controls.

### 4.4 Domain Services
- User/Profile Service: user data, preferences, grade/target curriculum.
- Content Service: question bank, lesson metadata, standards mapping.
- Session Service: live sessions, transcripts, whiteboard snapshots.
- Assessment Service: quizzes, mastery checks, skill progression.
- Analytics Service: KPIs, retention, mastery trends.

### 4.5 AI Orchestrator
- Prompt assembly from learner profile + current problem + history.
- Tool calling for deterministic math checks (CAS/symbolic solver).
- Output moderation and pedagogy policy checks.
- Multi-stage response pipeline:
  1) Classify request (hint/explain/solve/check)
  2) Retrieve relevant examples/knowledge
  3) Generate candidate response
  4) Verify math correctness via math engine
  5) Apply safety + age-appropriate tone filters

## 5. Data Model (Core Entities)
- `User(id, role, name, email, school_id, created_at)`
- `StudentProfile(user_id, grade_level, goals, accommodations)`
- `Skill(id, domain, standard_code, difficulty)`
- `Problem(id, skill_id, type, statement, answer_key, rubric)`
- `Session(id, student_id, tutor_id, mode, started_at, ended_at)`
- `Message(id, session_id, sender_type, content, metadata, created_at)`
- `Attempt(id, student_id, problem_id, input, correctness, feedback, created_at)`
- `Mastery(student_id, skill_id, score, confidence, updated_at)`

## 6. API Design (Sample Endpoints)
- `POST /auth/login`
- `GET /students/{id}/learning-path`
- `POST /sessions` (create live or async session)
- `POST /sessions/{id}/messages` (chat + AI response)
- `POST /attempts/evaluate` (evaluate student step/answer)
- `GET /students/{id}/mastery`
- `GET /teachers/{id}/class-analytics`

## 7. Adaptive Learning Flow
1. Student submits a problem or photo/OCR input.
2. System maps problem to skill taxonomy.
3. AI provides hint-first response (not full answer by default).
4. Student attempts next step.
5. Assessment service updates mastery score.
6. Learning path recalculates recommended tasks.

## 8. Security & Compliance
- Encrypt in transit (TLS 1.2+) and at rest (AES-256).
- PII minimization and scoped access controls.
- Audit logs for tutor interactions and admin actions.
- COPPA/FERPA-aligned data handling (if serving minors in the US).
- Content moderation for unsafe or non-educational prompts.

## 9. Reliability & Scalability
- Stateless services behind autoscaling groups/Kubernetes.
- Redis caching for hot reads (profiles, skill maps, session state).
- Queue-based async jobs for OCR, analytics ETL, notifications.
- Circuit breakers + retry policies around model/provider calls.
- SLO targets:
  - API p95 latency < 300ms (non-AI endpoints)
  - AI tutor response p95 < 3s
  - 99.9% monthly availability

## 10. Observability
- Centralized structured logs (request_id, user_id, session_id).
- Metrics: request latency, token usage, answer correctness proxy, churn.
- Distributed tracing across gateway, services, AI orchestrator.
- Alerting for error spikes, model timeout rates, queue backlog growth.

## 11. Deployment Reference
- Cloud: AWS/GCP/Azure.
- Runtime: Kubernetes for services, managed Postgres, managed Redis.
- CI/CD:
  - Run tests, lint, security scan.
  - Blue/green or canary deployments.
  - Feature flags for AI behavior changes.

## 12. Suggested Tech Stack
- Frontend: Next.js + TypeScript.
- Mobile: React Native.
- Backend: Node.js (NestJS) or Python (FastAPI).
- DB: PostgreSQL + Redis.
- Messaging: Kafka or RabbitMQ.
- AI: LLM API + symbolic math engine (e.g., SymPy service).
- Analytics: BigQuery/Snowflake + dbt.

## 13. MVP Scope (Phase 1)
- Student app with AI chat and step checking.
- Tutor dashboard for reviewing sessions.
- Teacher view for class-level mastery snapshots.
- Core skills: arithmetic, algebra I, geometry basics.
- English-only, web-first.

## 14. Future Enhancements
- Voice tutoring and multilingual support.
- SAT/ACT tracks and personalized exam prep.
- Gamification (streaks, badges, challenges).
- On-device inference for low-latency hinting.

## 15. Risks & Mitigations
- Hallucinated solutions: enforce math-engine verification.
- Over-reliance by students: hint scaffolding + answer delay policies.
- Cost volatility: token budgets, caching, response compression.
- Curriculum mismatch: standards-tagged content and region packs.
