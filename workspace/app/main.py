from __future__ import annotations

from uuid import uuid4

from collections.abc import Callable

from fastapi import Depends, FastAPI, Header, HTTPException, Request, Response, status

from app.models import (
    ClassAnalyticsResponse,
    CreateSessionRequest,
    CreateSessionResponse,
    EvaluateAttemptRequest,
    EvaluateAttemptResponse,
    LearningPathResponse,
    LoginRequest,
    LoginResponse,
    MasteryResponse,
    PostMessageRequest,
    PostMessageResponse,
    Role,
)
from app.services import TutorPlatformService
from app.store import InMemoryStore

app = FastAPI(title="Online Math Tutor API", version="0.1.0")
store = InMemoryStore()
svc = TutorPlatformService(store)


@app.middleware("http")
async def add_request_id(request: Request, call_next):
    request_id = request.headers.get("x-request-id", str(uuid4()))
    response: Response = await call_next(request)
    response.headers["x-request-id"] = request_id
    return response


def require_role(allowed_roles: set[Role]) -> Callable[[str], Role]:
    def dependency(x_user_role: str = Header(default=Role.student.value, alias="x-user-role")) -> Role:
        try:
            role = Role(x_user_role)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid role header") from exc
        if role not in allowed_roles:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden for role")
        return role

    return dependency


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


@app.post("/auth/login", response_model=LoginResponse)
def login(payload: LoginRequest):
    user = store.get_user_by_email(payload.email)
    if user is None or payload.password != "demo-pass":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    return LoginResponse(
        access_token=f"access-{user.id}",
        refresh_token=f"refresh-{user.id}",
        role=user.role,
        user_id=user.id,
    )


@app.get("/students/{student_id}/learning-path", response_model=LearningPathResponse)
def student_learning_path(
    student_id: str,
    _role: Role = Depends(require_role({Role.student, Role.tutor, Role.teacher, Role.parent, Role.admin})),
):
    if student_id not in store.users:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found")
    return svc.get_learning_path(student_id)


@app.post("/sessions", response_model=CreateSessionResponse, status_code=status.HTTP_201_CREATED)
def create_session(
    payload: CreateSessionRequest,
    _role: Role = Depends(require_role({Role.student, Role.tutor, Role.teacher, Role.admin})),
):
    if payload.student_id not in store.users:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Student not found")
    session = store.create_session(payload.student_id, payload.tutor_id, payload.mode.value)
    return CreateSessionResponse(session=session)


@app.post("/sessions/{session_id}/messages", response_model=PostMessageResponse, status_code=status.HTTP_201_CREATED)
def post_session_message(
    session_id: str,
    payload: PostMessageRequest,
    _role: Role = Depends(require_role({Role.student, Role.tutor, Role.teacher, Role.admin})),
):
    if session_id not in store.sessions:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found")
    user_msg, ai_msg = svc.handle_student_message(session_id, payload.sender_type, payload.content, payload.problem_id)
    return PostMessageResponse(message=user_msg, ai_reply=ai_msg)


@app.post("/attempts/evaluate", response_model=EvaluateAttemptResponse)
def evaluate_attempt(
    payload: EvaluateAttemptRequest,
    _role: Role = Depends(require_role({Role.student, Role.tutor, Role.teacher, Role.admin})),
):
    try:
        attempt, mastery = svc.evaluate_attempt(payload.student_id, payload.problem_id, payload.input)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return EvaluateAttemptResponse(attempt=attempt, updated_mastery=mastery)


@app.get("/students/{student_id}/mastery", response_model=MasteryResponse)
def student_mastery(
    student_id: str,
    _role: Role = Depends(require_role({Role.student, Role.tutor, Role.teacher, Role.parent, Role.admin})),
):
    return MasteryResponse(student_id=student_id, mastery=store.list_mastery(student_id))


@app.get("/teachers/{teacher_id}/class-analytics", response_model=ClassAnalyticsResponse)
def class_analytics(
    teacher_id: str,
    _role: Role = Depends(require_role({Role.teacher, Role.admin})),
):
    if teacher_id not in store.users:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Teacher not found")
    return ClassAnalyticsResponse(**svc.get_class_analytics(teacher_id))
