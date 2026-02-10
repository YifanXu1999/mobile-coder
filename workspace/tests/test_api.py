from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_login_success():
    response = client.post(
        "/auth/login",
        json={"email": "student@example.com", "password": "demo-pass"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["role"] == "student"
    assert payload["access_token"].startswith("access-")


def test_login_fail():
    response = client.post(
        "/auth/login",
        json={"email": "student@example.com", "password": "wrong"},
    )
    assert response.status_code == 401


def test_session_message_ai_reply():
    create = client.post(
        "/sessions",
        headers={"x-user-role": "student"},
        json={"student_id": "stu-1", "mode": "async"},
    )
    assert create.status_code == 201
    session_id = create.json()["session"]["id"]

    msg = client.post(
        f"/sessions/{session_id}/messages",
        headers={"x-user-role": "student"},
        json={"sender_type": "student", "content": "Can I get a hint?", "problem_id": "prob-1"},
    )
    assert msg.status_code == 201
    body = msg.json()
    assert body["message"]["sender_type"] == "student"
    assert body["ai_reply"]["sender_type"] == "ai"
    assert "Hint" in body["ai_reply"]["content"]


def test_attempt_evaluate_updates_mastery():
    response = client.post(
        "/attempts/evaluate",
        headers={"x-user-role": "student"},
        json={"student_id": "stu-1", "problem_id": "prob-1", "input": "3"},
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["attempt"]["correctness"] is True
    assert payload["updated_mastery"]["skill_id"] == "skill-alg-1"


def test_teacher_analytics_requires_role():
    forbidden = client.get("/teachers/tch-1/class-analytics", headers={"x-user-role": "student"})
    assert forbidden.status_code == 403
    allowed = client.get("/teachers/tch-1/class-analytics", headers={"x-user-role": "teacher"})
    assert allowed.status_code == 200
