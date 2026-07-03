import os
import shutil
from pathlib import Path

from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
from PIL import Image
import io
from google import genai

from ingest import process_pdf
from build_vector_db import create_vector_database, add_text_to_db
from query import ask_knowledge_vault

load_dotenv()

# ---------------------------------------------------------------------------
# Gemini client
# ---------------------------------------------------------------------------
gemini_api_key = os.environ.get("GEMINI_API_KEY")
if not gemini_api_key:
    print("WARNING: GEMINI_API_KEY is not set. OCR scanning will not work.")
gemini_client = genai.Client(api_key=gemini_api_key) if gemini_api_key else None

# ---------------------------------------------------------------------------
# FastAPI app
# ---------------------------------------------------------------------------
app = FastAPI(title="Knowledge Vault API", version="2.0.0")

# CORS: allow all origins in dev; tighten via ALLOWED_ORIGINS env var in prod
allowed_origins_env = os.environ.get("ALLOWED_ORIGINS", "*")
allowed_origins = (
    [o.strip() for o in allowed_origins_env.split(",")]
    if allowed_origins_env != "*"
    else ["*"]
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Directory where uploaded PDFs are stored
UPLOAD_DIR = Path("uploaded_pdfs")
UPLOAD_DIR.mkdir(exist_ok=True)

ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif"}
ALLOWED_PDF_TYPE = "application/pdf"
MAX_IMAGE_SIZE_MB = 10
MAX_PDF_SIZE_MB = 50


# ---------------------------------------------------------------------------
# Request / Response models
# ---------------------------------------------------------------------------
class QuestionRequest(BaseModel):
    question: str


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@app.get("/api/health")
async def health_check():
    """Simple liveness probe."""
    return {"status": "ok", "version": "2.0.0"}


@app.post("/api/ask")
async def ask_question(req: QuestionRequest):
    """Runs the full RAG pipeline for a given question."""
    if not req.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty.")
    try:
        answer = ask_knowledge_vault(req.question)
        return {"answer": answer}
    except RuntimeError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/ingest")
async def trigger_ingestion(file: UploadFile = File(None)):
    """
    Accepts an optional PDF upload.
    - If a file is provided, saves it and ingests it.
    - If no file, falls back to the default 'sample_syllabus.pdf'.
    """
    try:
        if file is not None:
            # Validate file type
            if file.content_type != ALLOWED_PDF_TYPE:
                raise HTTPException(
                    status_code=400,
                    detail="Only PDF files are accepted for ingestion.",
                )
            # Validate file size
            contents = await file.read()
            if len(contents) > MAX_PDF_SIZE_MB * 1024 * 1024:
                raise HTTPException(
                    status_code=413,
                    detail=f"File too large. Maximum size is {MAX_PDF_SIZE_MB} MB.",
                )
            # Save to disk
            safe_name = Path(file.filename).name  # strip any path traversal
            save_path = UPLOAD_DIR / safe_name
            with open(save_path, "wb") as f:
                f.write(contents)
            pdf_path = str(save_path)
        else:
            pdf_path = "sample_syllabus.pdf"

        create_vector_database(pdf_path)
        return {"message": f"Vector Database successfully built from '{Path(pdf_path).name}'!"}
    except HTTPException:
        raise
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/scan-page")
async def scan_physical_page(file: UploadFile = File(...)):
    """Receives a photo, extracts text via Gemini Vision, and adds it to the DB."""
    if gemini_client is None:
        raise HTTPException(
            status_code=503,
            detail="GEMINI_API_KEY is not configured on the server.",
        )
    # Validate content type
    if file.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Only JPEG, PNG, WebP, or GIF images are accepted.",
        )
    try:
        contents = await file.read()
        # Validate size
        if len(contents) > MAX_IMAGE_SIZE_MB * 1024 * 1024:
            raise HTTPException(
                status_code=413,
                detail=f"Image too large. Maximum size is {MAX_IMAGE_SIZE_MB} MB.",
            )
        image = Image.open(io.BytesIO(contents))

        print("-> Sending image to Gemini Vision...")
        response = gemini_client.models.generate_content(
            model="gemini-2.0-flash",
            contents=[
                (
                    "Extract all the educational text, paragraphs, and concepts from "
                    "this textbook page exactly as written. Do not add any conversational "
                    "text, just return the raw textbook text."
                ),
                image,
            ],
        )

        extracted_text = response.text
        if not extracted_text or not extracted_text.strip():
            raise HTTPException(
                status_code=422,
                detail="Gemini could not find any text in this image.",
            )

        print("-> Extracted text successfully! Appending to Vector DB...")
        add_text_to_db(extracted_text)

        return {"message": "Physical page successfully digitized and added to your Vault!"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/documents")
async def list_documents():
    """Returns a list of PDF files that have been uploaded."""
    pdfs = [f.name for f in UPLOAD_DIR.iterdir() if f.suffix.lower() == ".pdf"]
    # Also include the default sample if it exists
    if os.path.exists("sample_syllabus.pdf") and "sample_syllabus.pdf" not in pdfs:
        pdfs.insert(0, "sample_syllabus.pdf")
    return {"documents": pdfs}


# ---------------------------------------------------------------------------
# Serve React frontend (production / Docker only)
# ---------------------------------------------------------------------------
frontend_dist = os.path.join(os.path.dirname(__file__), "frontend", "dist")
if os.path.exists(frontend_dist):
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="frontend")
else:
    print(
        "Warning: frontend/dist not found. "
        "Run 'npm run build' in the frontend directory to serve the UI."
    )

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000, reload=True)
