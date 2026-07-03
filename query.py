import os
from dotenv import load_dotenv
from langchain_community.vectorstores import Chroma
from langchain_huggingface import HuggingFaceEmbeddings
from groq import Groq

load_dotenv()

# ---------------------------------------------------------------------------
# Cached singletons – loaded once per process, not once per request
# ---------------------------------------------------------------------------
_embeddings = None
_vector_db = None
_groq_client = None


def get_vector_db():
    """Returns a cached ChromaDB connection, creating it on the first call."""
    global _embeddings, _vector_db
    if _embeddings is None:
        print("-> Loading Embedding Model into RAM (Cold Start)...")
        _embeddings = HuggingFaceEmbeddings(model_name="all-MiniLM-L6-v2")

    if _vector_db is None:
        if not os.path.exists("./chroma_db"):
            raise RuntimeError(
                "Vector database not found. "
                "Please ingest a PDF first via the 'Sync' button."
            )
        print("-> Connecting to ChromaDB...")
        _vector_db = Chroma(
            persist_directory="./chroma_db",
            embedding_function=_embeddings,
        )
    return _vector_db


def get_groq_client():
    """Returns a cached Groq client."""
    global _groq_client
    if _groq_client is None:
        api_key = os.getenv("GROQ_API_KEY")
        if not api_key:
            raise RuntimeError("GROQ_API_KEY is not set in the environment.")
        _groq_client = Groq(api_key=api_key)
    return _groq_client


def ask_knowledge_vault(user_question: str) -> str:
    """
    Full RAG pipeline:
      1. Retrieve the 5 most relevant chunks from ChromaDB.
      2. Build a grounded prompt.
      3. Generate an answer via Groq (Llama 3.3 70B).
    Returns the answer string.
    """
    print(f"\nQuestion: {user_question}")
    print("-" * 50)

    # --- Retrieval ---
    vector_db = get_vector_db()
    print("-> Retrieving relevant knowledge from the Vector DB...")
    results = vector_db.similarity_search(user_question, k=5)

    if not results:
        return (
            "I couldn't find any relevant information in your Knowledge Vault. "
            "Please make sure you have synced a document first."
        )

    retrieved_context = "\n\n---\n\n".join(
        [f"[Chunk {i+1}]:\n{doc.page_content}" for i, doc in enumerate(results)]
    )

    # --- Generation ---
    prompt = f"""You are an expert AI studying assistant. Answer the student's question \
using ONLY the context retrieved from their textbook/syllabus below.

Rules:
- Base your answer strictly on the provided context.
- If the context contains an obvious factual or printing error, politely note it and \
provide the correct information.
- If the context does not contain the answer, respond with: \
"I don't have enough information in the textbook to answer that."
- Format your answer clearly using markdown where helpful (bullet points, bold terms, etc.).

CONTEXT RETRIEVED FROM TEXTBOOK:
{retrieved_context}

STUDENT QUESTION:
{user_question}
"""

    print("-> Generating answer via Groq LLM...")
    client = get_groq_client()
    response = client.chat.completions.create(
        model="llama-3.3-70b-versatile",
        messages=[{"role": "user", "content": prompt}],
        temperature=0.3,
    )

    answer = response.choices[0].message.content
    print("\n[AI Answer]:")
    print(answer)
    print("=" * 50)
    return answer


if __name__ == "__main__":
    ask_knowledge_vault("What is the main topic of this document?")
