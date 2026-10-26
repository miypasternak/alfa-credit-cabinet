from fastapi import APIRouter

from app.api.v1 import applications, auth, companies, feed, misc, products, studio

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(products.router)
api_router.include_router(companies.router)
api_router.include_router(applications.router)
api_router.include_router(misc.loans_router)
api_router.include_router(misc.notifications_router)
api_router.include_router(misc.bank_router)
api_router.include_router(misc.demo_router)
api_router.include_router(feed.feed_router)
api_router.include_router(feed.assistant_router)
api_router.include_router(feed.news_router)
api_router.include_router(studio.router)
