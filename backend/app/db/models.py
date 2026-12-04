"""Import domain models so Alembic sees every table in Base.metadata."""

from app.modules.auth.models import AuthSession, LoginAttempt
from app.modules.files.models import StudentFile
from app.modules.groups.models import Group, GroupStatus
from app.modules.homeworks.models import Homework, HomeworkHistory, HomeworkItem, HomeworkStatus
from app.modules.knowledge.models import (
    KnowledgeDocument,
    KnowledgeFavorite,
    KnowledgeImportMapping,
    KnowledgeImportMode,
    KnowledgeImportRun,
    KnowledgeKind,
    KnowledgeLibraryState,
    KnowledgeLibraryStatus,
    KnowledgeSourceFormat,
)
from app.modules.legacy_io.models import ImportRun, LegacyIdMapping
from app.modules.meetings.models import Meeting
from app.modules.notifications.models import Notification
from app.modules.owner_requests.models import OwnerRequest, OwnerRequestActivity
from app.modules.strategies.models import (
    AnyaApproval,
    ApprovalStatus,
    ReviewStatus,
    Strategy,
    StrategySection,
    StrategyTask,
    StrategyTemplate,
    StudyStatus,
    TaskHistory,
)
from app.modules.students.models import Student, StudentStage
from app.modules.users.audit import AuditAction, AuditEvent
from app.modules.users.models import User, UserRole

__all__ = [
    "AuditAction",
    "AuditEvent",
    "AuthSession",
    "Group",
    "GroupStatus",
    "Homework",
    "HomeworkHistory",
    "HomeworkItem",
    "HomeworkStatus",
    "ImportRun",
    "LegacyIdMapping",
    "LoginAttempt",
    "KnowledgeDocument",
    "KnowledgeFavorite",
    "KnowledgeImportMapping",
    "KnowledgeImportMode",
    "KnowledgeImportRun",
    "KnowledgeKind",
    "KnowledgeLibraryState",
    "KnowledgeLibraryStatus",
    "KnowledgeSourceFormat",
    "Meeting",
    "Notification",
    "OwnerRequest",
    "OwnerRequestActivity",
    "Student",
    "StudentFile",
    "StudentStage",
    "Strategy",
    "StrategySection",
    "StrategyTask",
    "StrategyTemplate",
    "StudyStatus",
    "ReviewStatus",
    "TaskHistory",
    "AnyaApproval",
    "ApprovalStatus",
    "User",
    "UserRole",
]
