# Online Math Tutor API (MVP Scaffold)

This repository contains a FastAPI implementation derived from `architect.md`.

## Implemented endpoints

- `POST /auth/login`
- `GET /students/{id}/learning-path`
- `POST /sessions`
- `POST /sessions/{id}/messages`
- `POST /attempts/evaluate`
- `GET /students/{id}/mastery`
- `GET /teachers/{id}/class-analytics`
- `GET /healthz`

## Quickstart

```bash
python -m venv .venv
source .venv/bin/activate
pip install -e ".[dev]"
uvicorn app.main:app --reload
```

Use `x-user-role` header for role-based access in protected endpoints.
Default demo logins use password: `demo-pass`.

- `student@example.com`
- `teacher@example.com`
- `tutor@example.com`

## Notes

- Data storage is in-memory and seeded for demo/testing.
- The AI orchestration is a deterministic stub that follows a hint-first policy and basic request classification.
