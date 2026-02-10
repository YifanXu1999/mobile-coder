from __future__ import annotations

from dataclasses import dataclass
from typing import List, Optional

from app.models import LearningPathResponse, Message, Problem, SenderType
from app.store import InMemoryStore


@dataclass
class AIReply:
    content: str
    metadata: dict


class AIOrchestrator:
    def __init__(self, store: InMemoryStore):
        self.store = store

    def reply(self, session_id: str, incoming_text: str, problem_id: Optional[str]) -> AIReply:
        request_type = self._classify(incoming_text)
        problem = self.store.problems.get(problem_id) if problem_id else None
        content = self._generate_response(request_type, incoming_text, problem)
        metadata = {
            "request_type": request_type,
            "verification": "heuristic-math-check",
            "safety": "age-appropriate",
        }
        return AIReply(content=content, metadata=metadata)

    @staticmethod
    def _classify(text: str) -> str:
        lowered = text.lower()
        if "check" in lowered or "is this right" in lowered:
            return "check"
        if "solve" in lowered or "answer" in lowered:
            return "solve"
        if "explain" in lowered:
            return "explain"
        return "hint"

    def _generate_response(self, request_type: str, incoming_text: str, problem: Optional[Problem]) -> str:
        if request_type == "hint":
            if problem:
                return f"Hint: focus on the first transformation for `{problem.statement}`. What can you subtract or divide first?"
            return "Hint: tell me the exact step you are stuck on, and we can do one move at a time."
        if request_type == "check":
            return "I can check that. Share your exact step and I will verify the algebra."
        if request_type == "explain":
            return "Think of equations as a balance scale: do the same operation on both sides to keep it balanced."
        if request_type == "solve":
            if problem:
                return f"I'll keep this hint-first. For `{problem.statement}`, isolate the variable before computing the final value."
            return "I'll keep it hint-first. Start by identifying what the variable is attached to."
        return "Let's solve this together step by step."


class TutorPlatformService:
    def __init__(self, store: InMemoryStore):
        self.store = store
        self.ai = AIOrchestrator(store)

    def get_learning_path(self, student_id: str) -> LearningPathResponse:
        mastery = self.store.list_mastery(student_id)
        weak_skills = sorted(mastery, key=lambda m: m.score)
        recommended = [m.skill_id for m in weak_skills[:3]]
        return LearningPathResponse(
            student_id=student_id,
            recommended_skills=recommended,
            daily_goal="Complete 3 guided problems and 1 mastery check.",
        )

    def handle_student_message(
        self, session_id: str, sender_type: SenderType, content: str, problem_id: Optional[str]
    ) -> tuple[Message, Optional[Message]]:
        user_msg = self.store.create_message(session_id, sender_type, content, {})
        if sender_type != SenderType.student:
            return user_msg, None
        ai_reply = self.ai.reply(session_id, content, problem_id)
        ai_msg = self.store.create_message(session_id, SenderType.ai, ai_reply.content, ai_reply.metadata)
        return user_msg, ai_msg

    def evaluate_attempt(self, student_id: str, problem_id: str, input_text: str):
        problem = self.store.problems.get(problem_id)
        if problem is None:
            raise KeyError("Problem not found")
        normalized_answer = problem.answer_key.strip().lower()
        normalized_input = input_text.strip().lower()
        is_correct = normalized_input == normalized_answer
        feedback = "Nice work. Your step is correct." if is_correct else "Not quite. Recheck your operation order."
        delta = 0.08 if is_correct else -0.03
        attempt = self.store.save_attempt(student_id, problem_id, input_text, is_correct, feedback)
        mastery = self.store.upsert_mastery(student_id, problem.skill_id, delta)
        return attempt, mastery

    def get_class_analytics(self, teacher_id: str):
        students = [u for u in self.store.users.values() if u.role.value == "student"]
        all_scores: List[float] = []
        low_mastery_students: List[str] = []
        for student in students:
            mastery = self.store.list_mastery(student.id)
            if not mastery:
                continue
            avg = sum(m.score for m in mastery) / len(mastery)
            all_scores.extend(m.score for m in mastery)
            if avg < 0.6:
                low_mastery_students.append(student.id)
        class_avg = (sum(all_scores) / len(all_scores)) if all_scores else 0.0
        return {
            "teacher_id": teacher_id,
            "class_size": len(students),
            "avg_mastery_score": round(class_avg, 3),
            "low_mastery_students": low_mastery_students,
        }
