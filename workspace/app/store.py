from __future__ import annotations

from collections import defaultdict
from typing import Dict, List, Optional, Tuple
from uuid import uuid4

from app.models import (
    Attempt,
    Mastery,
    Message,
    Problem,
    Role,
    SenderType,
    Session,
    Skill,
    StudentProfile,
    User,
    utc_now,
)


class InMemoryStore:
    def __init__(self) -> None:
        self.users: Dict[str, User] = {}
        self.users_by_email: Dict[str, User] = {}
        self.profiles: Dict[str, StudentProfile] = {}
        self.skills: Dict[str, Skill] = {}
        self.problems: Dict[str, Problem] = {}
        self.sessions: Dict[str, Session] = {}
        self.messages_by_session: Dict[str, List[Message]] = defaultdict(list)
        self.attempts: Dict[str, Attempt] = {}
        self.mastery_by_student_skill: Dict[Tuple[str, str], Mastery] = {}
        self._seed_data()

    def _seed_data(self) -> None:
        student = User(
            id="stu-1",
            role=Role.student,
            name="Alex Student",
            email="student@example.com",
            school_id="school-1",
        )
        teacher = User(
            id="tch-1",
            role=Role.teacher,
            name="Taylor Teacher",
            email="teacher@example.com",
            school_id="school-1",
        )
        tutor = User(
            id="tut-1",
            role=Role.tutor,
            name="Riley Tutor",
            email="tutor@example.com",
            school_id="school-1",
        )
        for user in [student, teacher, tutor]:
            self.users[user.id] = user
            self.users_by_email[user.email] = user

        self.profiles[student.id] = StudentProfile(
            user_id=student.id,
            grade_level="8",
            goals=["Master linear equations"],
            accommodations=[],
        )

        self.skills["skill-alg-1"] = Skill(
            id="skill-alg-1", domain="algebra", standard_code="CCSS.8.EE.C.7", difficulty=3
        )
        self.skills["skill-geo-1"] = Skill(
            id="skill-geo-1",
            domain="geometry",
            standard_code="CCSS.8.G.A.1",
            difficulty=2,
        )
        self.problems["prob-1"] = Problem(
            id="prob-1",
            skill_id="skill-alg-1",
            type="equation",
            statement="Solve for x: 2x + 4 = 10",
            answer_key="3",
            rubric="Isolate x and verify.",
        )
        self.problems["prob-2"] = Problem(
            id="prob-2",
            skill_id="skill-geo-1",
            type="geometry",
            statement="What is the area of a rectangle with sides 3 and 4?",
            answer_key="12",
            rubric="Use area = length * width.",
        )
        self.mastery_by_student_skill[(student.id, "skill-alg-1")] = Mastery(
            student_id=student.id, skill_id="skill-alg-1", score=0.62, confidence=0.71
        )
        self.mastery_by_student_skill[(student.id, "skill-geo-1")] = Mastery(
            student_id=student.id, skill_id="skill-geo-1", score=0.74, confidence=0.75
        )

    @staticmethod
    def make_id(prefix: str) -> str:
        return f"{prefix}-{uuid4().hex[:10]}"

    def get_user_by_email(self, email: str) -> Optional[User]:
        return self.users_by_email.get(email)

    def create_session(self, student_id: str, tutor_id: Optional[str], mode: str) -> Session:
        session = Session(id=self.make_id("sess"), student_id=student_id, tutor_id=tutor_id, mode=mode)
        self.sessions[session.id] = session
        return session

    def create_message(self, session_id: str, sender: SenderType, content: str, metadata: dict) -> Message:
        message = Message(
            id=self.make_id("msg"),
            session_id=session_id,
            sender_type=sender,
            content=content,
            metadata=metadata,
        )
        self.messages_by_session[session_id].append(message)
        return message

    def get_session_messages(self, session_id: str) -> List[Message]:
        return self.messages_by_session[session_id]

    def save_attempt(
        self, student_id: str, problem_id: str, input_value: str, correctness: bool, feedback: str
    ) -> Attempt:
        attempt = Attempt(
            id=self.make_id("att"),
            student_id=student_id,
            problem_id=problem_id,
            input=input_value,
            correctness=correctness,
            feedback=feedback,
        )
        self.attempts[attempt.id] = attempt
        return attempt

    def upsert_mastery(self, student_id: str, skill_id: str, delta: float) -> Mastery:
        key = (student_id, skill_id)
        mastery = self.mastery_by_student_skill.get(key)
        if mastery is None:
            mastery = Mastery(student_id=student_id, skill_id=skill_id, score=0.5, confidence=0.5)
        mastery.score = max(0.0, min(1.0, mastery.score + delta))
        mastery.confidence = max(0.0, min(1.0, mastery.confidence + (delta / 2)))
        mastery.updated_at = utc_now()
        self.mastery_by_student_skill[key] = mastery
        return mastery

    def list_mastery(self, student_id: str) -> List[Mastery]:
        return [m for (sid, _), m in self.mastery_by_student_skill.items() if sid == student_id]
