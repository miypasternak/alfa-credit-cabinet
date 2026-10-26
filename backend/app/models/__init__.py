"""Все модели импортируются здесь — так их видит Alembic autogenerate."""

from app.models.application import Application, ApplicationEvent, Document
from app.models.assistant import AssistantMessage
from app.models.auth_event import AuthEvent
from app.models.company import Company, CompanyMember
from app.models.feed import FeedHidden, FeedNews
from app.models.loan import Loan
from app.models.product import Product
from app.models.rate_limit import RateCounter
from app.models.settings import DemoSettings, NotificationRead
from app.models.synthetic import SyntheticClient
from app.models.user import User

__all__ = [
    "Application",
    "ApplicationEvent",
    "AssistantMessage",
    "AuthEvent",
    "Company",
    "CompanyMember",
    "DemoSettings",
    "Document",
    "FeedHidden",
    "FeedNews",
    "Loan",
    "NotificationRead",
    "Product",
    "RateCounter",
    "SyntheticClient",
    "User",
]
