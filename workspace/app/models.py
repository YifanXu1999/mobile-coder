from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Dict, List, Optional

from pydantic import BaseModel, EmailStr, Field


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Role(str, Enum):
    student = "student"
    tutor = "tutor"
    teacher = "teacher"
    parent = "parent"
    admin = "admin"


class User(BaseModel):
    id: str
    role: Role
    name: str
    email: EmailStr
    school_id: Optional[str] = None
    created_at: datetime = Field(default_factory=utc_now)


class StudentProfile(BaseModel):
    user_id: str
    grade_level: str
    goals: List[str] = Field(default_factory=list)
    accommodations: List[str] = Field(default_factory=list)


class Skill(BaseModel):
    id: str
    domain: str
    standard_code: str
    difficulty: int


class Problem(BaseModel):
    id: str
    skill_id: str
    type: str
    statement: str
    answer_key: str
    rubric: str


class SessionMode(str, Enum):
    live = "live"
    async_mode = "async"


class Session(BaseModel):
    id: str
    student_id: str
    tutor_id: Optional[str] = None
    mode: SessionMode
    started_at: datetime = Field(default_factory=utc_now)
    ended_at: Optional[datetime] = None


class SenderType(str, Enum):
    student = "student"
    tutor = "tutor"
    ai = "ai"


class Message(BaseModel):
    id: str
    session_id: str
    sender_type: SenderType
    content: str
    metadata: Dict[str, str] = Field(default_factory=dict)
    created_at: datetime = Field(default_factory=utc_now)


class Attempt(BaseModel):
    id: str
    student_id: str
    problem_id: str
    input: str
    correctness: bool
    feedback: str
    created_at: datetime = Field(default_factory=utc_now)


class Mastery(BaseModel):
    student_id: str
    skill_id: str
    score: float = 0.0
    confidence: float = 0.0
    updated_at: datetime = Field(default_factory=utc_now)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class LoginResponse(BaseModel):
    access_token: str
    refresh_token: str
    role: Role
    user_id: str


class LearningPathResponse(BaseModel):
    student_id: str
    recommended_skills: List[str]
    daily_goal: str


class CreateSessionRequest(BaseModel):
    student_id: str
    tutor_id: Optional[str] = None
    mode: SessionMode


class CreateSessionResponse(BaseModel):
    session: Session


class PostMessageRequest(BaseModel):
    sender_type: SenderType
    content: str
    problem_id: Optional[str] = None


class PostMessageResponse(BaseModel):
    message: Message
    ai_reply: Optional[Message] = None


class EvaluateAttemptRequest(BaseModel):
    student_id: str
    problem_id: str
    input: str


class EvaluateAttemptResponse(BaseModel):
    attempt: Attempt
    updated_mastery: Mastery


class MasteryResponse(BaseModel):
    student_id: str
    mastery: List[Mastery]


class ClassAnalyticsResponse(BaseModel):
    teacher_id: str
    class_size: int
    avg_mastery_score: float
    low_mastery_students: List[str]
