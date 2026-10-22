from fastapi import APIRouter

from app.api.v1 import auth, companies, products

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(products.router)
api_router.include_router(companies.router)
