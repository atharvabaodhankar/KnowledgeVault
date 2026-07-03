import os
from langchain_community.vectorstores import Chroma
from langchain_huggingface import HuggingFaceEmbeddings
from langchain_text_splitters import RecursiveCharacterTextSplitter
from ingest import process_pdf

# Cache embeddings model globally so it is only loaded once per process
_embeddings = None

def get_embeddings():
    global _embeddings
    if _embeddings is None:
        print("-> Loading Embedding Model into RAM (Cold Start)...")
        _embeddings = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")
    return _embeddings


def create_vector_database(pdf_path: str = "sample_syllabus.pdf"):
    """Chunks the given PDF and stores embeddings in ChromaDB."""
    if not os.path.exists(pdf_path):
        raise FileNotFoundError(f"{pdf_path} not found. Please upload a PDF first.")

    print(f"1. Extracting and Chunking PDF: {pdf_path}...")
    chunks = process_pdf(pdf_path)

    print("2. Embedding chunks and saving to ChromaDB...")
    vector_db = Chroma.from_documents(
        documents=chunks,
        embedding=get_embeddings(),
        persist_directory="./chroma_db",
    )
    print("-> Vector Database successfully created and saved to disk!")
    return vector_db


def add_text_to_db(raw_text: str):
    """Chunks raw OCR text and appends it to the existing ChromaDB."""
    print("-> Chunking OCR Text...")
    splitter = RecursiveCharacterTextSplitter(chunk_size=500, chunk_overlap=50)
    chunks = splitter.create_documents([raw_text])

    vector_db = Chroma(
        persist_directory="./chroma_db",
        embedding_function=get_embeddings(),
    )

    print("-> Adding new OCR chunks to Vector Database...")
    vector_db.add_documents(chunks)
    print("-> OCR text successfully appended to Vector Vault!")


if __name__ == "__main__":
    create_vector_database()
