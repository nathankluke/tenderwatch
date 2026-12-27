"""Pydantic models for request/response validation."""

from pydantic import BaseModel, EmailStr, Field
from typing import Dict, List, Literal, Optional
from datetime import date, datetime


# ─── Profiles ───────────────────────────────────────────────────────────────

class ProfileCreate(BaseModel):
    name: str
    description: Optional[str] = None

Scope = Literal[
    "nachtrag", "bauueberwachung", "projektsteuerung", "planung",
    "fachueberwachung", "bau_lieferung", "betrieb_it", "sonstiges",
]

class Department(BaseModel):
    id: str = Field(max_length=40)
    name: str = Field(min_length=1, max_length=80)
    regions: List[str] = Field(max_length=30)  # home regions, NUTS codes
    # Offered services and how far each reaches: home regions, Germany or everywhere
    scopes: Dict[Scope, Literal["home", "de", "all"]]
    project_types: List[str] = Field([], max_length=20)  # empty = all

class ProfileUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    daily_email_enabled: Optional[bool] = None
    search_profile: Optional[str] = Field(None, max_length=4000)
    region_priority: Optional[Dict[str, Literal[0, 1, 2]]] = None
    show_change_orders: Optional[bool] = None
    departments: Optional[List[Department]] = Field(None, max_length=20)

class Profile(BaseModel):
    id: str
    user_id: str
    name: str
    description: Optional[str]
    daily_email_enabled: bool
    created_at: datetime


# ─── Keywords ───────────────────────────────────────────────────────────────

class KeywordCreate(BaseModel):
    keyword: str = Field(min_length=2, max_length=100)
    category: Literal["leistung", "allgemein", "firma"] = "leistung"

class KeywordList(BaseModel):
    keywords: List[KeywordCreate]

class KeywordApprove(BaseModel):
    keyword_ids: List[str]

class Keyword(BaseModel):
    id: str
    profile_id: str
    keyword: str
    category: str
    source: str
    approved: bool
    created_at: datetime


# ─── Tenders ────────────────────────────────────────────────────────────────

class TenderSummary(BaseModel):
    id: str
    external_id: str
    platform: str
    title: str
    client: Optional[str]
    deadline: Optional[date]
    publication_date: Optional[date]
    summary: Optional[str]
    url: Optional[str]
    pdf_url: Optional[str]
    # Joined from tender_scores
    score: Optional[int] = None
    matched_keywords: Optional[List[str]] = None
    # Joined from tender_status
    status: Optional[str] = None


class TenderDetail(TenderSummary):
    description: Optional[str]


class TenderStatusUpdate(BaseModel):
    status: Literal["interested", "working_on", "dismissed", "bid", "no_bid"]
    profile_id: str


class TenderRatingUpdate(BaseModel):
    profile_id: str
    rating: Literal["passt", "spaeter", "passt_nicht"]
    note: Optional[str] = Field(None, max_length=1000)


# ─── Projects and team ──────────────────────────────────────────────────────

class ProjectUpdate(BaseModel):
    profile_id: str
    priority: Optional[Literal[1, 2, 3, 4]] = None
    vote_until: Optional[date] = None
    notes: Optional[str] = Field(None, max_length=4000)
    assignees: Optional[List[str]] = None

class VoteUpdate(BaseModel):
    profile_id: str
    approve: bool
    comment: Optional[str] = Field(None, max_length=1000)

class MemberUpdate(BaseModel):
    name: str = Field(min_length=1, max_length=80)

class InviteCreate(MemberUpdate):
    email: EmailStr

class InviteToken(BaseModel):
    token: str = Field(max_length=100)

class InviteAccept(InviteToken, MemberUpdate):
    password: str = Field(min_length=8, max_length=72)


# ─── Dashboard ──────────────────────────────────────────────────────────────

class DashboardResponse(BaseModel):
    last_scrape_at: Optional[datetime]
    last_scrape_status: Optional[str]


# ─── PDF Uploads ─────────────────────────────────────────────────────────────

class ExtractedKeyword(BaseModel):
    keyword: str
    category: str
    approved: bool = False

class PDFUploadResponse(BaseModel):
    upload_id: str
    filename: str
    extracted_keywords: List[ExtractedKeyword]
    status: str

class KeywordApprovalRequest(BaseModel):
    keywords: List[ExtractedKeyword]  # only the ones the user approved


# ─── Email Recipients ───────────────────────────────────────────────────────

class EmailRecipientCreate(BaseModel):
    email: EmailStr
    name: Optional[str] = None

class EmailRecipient(BaseModel):
    id: str
    profile_id: str
    email: str
    name: Optional[str]
    created_at: datetime
