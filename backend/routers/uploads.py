import uuid
from fastapi import APIRouter, Depends, UploadFile, File, Form, HTTPException
from typing import Optional
from middleware.auth import get_user_id
from db.supabase_client import get_client
from models.schemas import KeywordList
from routers.keywords import save_keywords
from services.access import require_member

router = APIRouter()
BUCKET = "pdf-uploads"


@router.post("/{profile_id}/upload-pdf")
def upload_pdf(
    profile_id: str,
    file: UploadFile = File(...),
    project_name: Optional[str] = Form(None),
    user_id: str = Depends(get_user_id),
):
    if not (file.filename or "").lower().endswith(".pdf"):
        raise HTTPException(400, "Nur PDF-Dateien erlaubt")

    require_member(profile_id, user_id)
    client = get_client()

    # Upload to Supabase Storage
    file_bytes = file.file.read()
    # The storage rejects umlauts in paths, so the original name is only kept in the table
    storage_path = f"{user_id}/{profile_id}/{uuid.uuid4()}.pdf"
    client.storage.from_(BUCKET).upload(
        storage_path,
        file_bytes,
        file_options={"content-type": "application/pdf"},
    )

    # Create DB record (status: processing)
    record_data = {
        "profile_id": profile_id,
        "user_id": user_id,
        "storage_path": storage_path,
        "filename": file.filename,
        "status": "processing",
    }
    if project_name:
        record_data["project_name"] = project_name.strip()

    upload_record = client.table("pdf_uploads").insert(record_data).execute()
    upload_id = upload_record.data[0]["id"]

    # Extract text + keywords via Claude
    try:
        from services.pdf_service import extract_text_from_bytes
        from services.ai_service import extract_keywords_from_text

        text = extract_text_from_bytes(file_bytes)
        if not text:
            raise ValueError("Kein Text extrahiert")

        keywords = extract_keywords_from_text(text)

        # Update DB record
        client.table("pdf_uploads").update({
            "status": "pending_approval",
            "extracted_keywords": keywords,
        }).eq("id", upload_id).execute()

        return {
            "upload_id": upload_id,
            "filename": file.filename,
            "project_name": project_name,
            "extracted_keywords": keywords,
            "status": "pending_approval",
        }

    except Exception as e:
        client.table("pdf_uploads").update({
            "status": "error",
            "error_message": str(e)[:500],
        }).eq("id", upload_id).execute()
        raise HTTPException(500, f"Verarbeitung fehlgeschlagen: {e}")


@router.post("/{profile_id}/upload-pdf/{upload_id}/approve")
def approve_pdf_keywords(
    profile_id: str,
    upload_id: str,
    body: KeywordList,
    user_id: str = Depends(get_user_id),
):
    """Save the user-approved keywords from a PDF upload."""
    require_member(profile_id, user_id)
    saved = save_keywords(profile_id, user_id, body.keywords, "pdf_extracted")
    client = get_client()
    client.table("pdf_uploads").update({"status": "approved"}).eq(
        "id", upload_id
    ).eq("profile_id", profile_id).execute()
    return {"saved": len(saved)}


@router.delete("/{profile_id}/uploads/{upload_id}", status_code=204)
def delete_upload(
    profile_id: str,
    upload_id: str,
    user_id: str = Depends(get_user_id),
):
    """Delete a PDF upload and its associated extracted keywords."""
    require_member(profile_id, user_id)
    client = get_client()

    # Get the upload record
    upload = client.table("pdf_uploads").select("*").eq(
        "id", upload_id
    ).eq("profile_id", profile_id).single().execute()

    if not upload.data:
        raise HTTPException(404, "Upload nicht gefunden")

    # Delete from storage
    try:
        storage_path = upload.data.get("storage_path")
        if storage_path:
            client.storage.from_(BUCKET).remove([storage_path])
    except Exception:
        pass  # Storage delete is best-effort

    # Delete keywords that came from this PDF
    if upload.data.get("extracted_keywords"):
        kw_list = [kw["keyword"] for kw in upload.data["extracted_keywords"] if kw.get("keyword")]
        if kw_list:
            client.table("keywords").delete().eq(
                "profile_id", profile_id
            ).eq("source", "pdf_extracted").in_("keyword", kw_list).execute()

    # Delete the upload record
    client.table("pdf_uploads").delete().eq("id", upload_id).execute()


@router.get("/{profile_id}/uploads")
def list_uploads(profile_id: str, user_id: str = Depends(get_user_id)):
    require_member(profile_id, user_id)
    client = get_client()
    result = client.table("pdf_uploads").select(
        "id, filename, project_name, storage_path, status, created_at, extracted_keywords"
    ).eq("profile_id", profile_id).order(
        "created_at", desc=True
    ).execute()
    return result.data
