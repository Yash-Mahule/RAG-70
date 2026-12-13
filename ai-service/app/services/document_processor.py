"""Digital PDF document processing pipeline orchestrator (FastAPI).

Owns the order of operations:
  extract -> clean -> chunk -> embed -> index Qdrant -> persist artifacts
and is where embeddings are generated and vectors upserted. It writes job
progress to `manual_processing_jobs` (the single permitted FastAPI->Mongo write)
and returns the structured result that Express persists to Mongo.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from qdrant_client.models import PointStruct

from app.clients.mongo import JobProgressWriter, new_progress_writer
from app.clients.ollama import OllamaEmbeddingClient
from app.clients.qdrant import (
    build_chunk_payload,
    manual_chunk_point_id,
    new_qdrant_client,
)
from app.core.config import Settings
from app.core.errors import ServiceError
from app.core.logging import get_logger
from app.pipeline.chunk import chunk_document
from app.pipeline.clean import clean_text
from app.pipeline.extract import PageExtraction, extract_pdf_pages

log = get_logger()

# Embedding-version slug recorded in every payload.
EMBEDDING_VERSION = "ev1"

# Batch size for embedding calls.
EMBED_BATCH = 32


class ProcessRequest:
    """Validated processing request (values come from the router's model)."""

    def __init__(self, **kwargs: Any) -> None:
        self.job_id: str = kwargs["job_id"]
        self.manual_id: str = kwargs["manual_id"]
        self.storage_path: str = kwargs["storage_path"]
        self.machine_model_id: str = kwargs.get("machine_model_id", "") or ""
        self.machine_id: str | None = kwargs.get("machine_id") or None
        self.manual: dict[str, Any] = kwargs.get("manual", {}) or {}
        self.options: dict[str, Any] = kwargs.get("options", {}) or {}


def _resolve_pdf(settings: Settings, storage_path: str) -> Path:
    """Resolve the PDF path under the storage root, rejecting traversal."""
    root = settings.storage_root_path.resolve()
    candidate = (root / storage_path).resolve()
    try:
        is_inside = candidate.is_relative_to(root)  # type: ignore[attr-defined]
    except AttributeError:
        is_inside = root in candidate.parents or candidate == root
    if not is_inside:
        raise ServiceError(
            "VALIDATION_ERROR",
            "The requested storage path is outside the storage root.",
        )
    if not candidate.exists() or not candidate.is_file():
        raise ServiceError(
            "VALIDATION_ERROR",
            "The PDF file for this manual was not found on disk.",
        )
    return candidate


async def process_manual(req: ProcessRequest, settings: Settings) -> dict[str, Any]:
    """Run the digital PDF pipeline and return the structured result for Express."""
    opts = req.options
    writer: JobProgressWriter = new_progress_writer(settings, req.job_id)
    pdf_path = _resolve_pdf(settings, req.storage_path)

    try:
        # ---- 1. Extract -------------------------------------------------------
        await writer.update(current_stage="extracting_text", progress_percent=15)
        pages = extract_pdf_pages(str(pdf_path))
        page_count = len(pages)

        if page_count == 0:
            raise ServiceError(
                "VALIDATION_ERROR",
                "The PDF has no readable pages. It may be corrupted or empty.",
            )

        if all(not (p.raw_text or "").strip() for p in pages):
            raise ServiceError(
                "VALIDATION_ERROR",
                "No extractable text was found in this PDF. "
                "Only digital text-based PDF manuals are supported.",
            )

        # ---- 2. Clean ----------------------------------------------------------
        await writer.update(current_stage="text_cleaning", progress_percent=40)
        for page in pages:
            cleaned = clean_text(page.raw_text)
            if not cleaned.strip() and (page.raw_text or "").strip():
                log.warning(
                    "cleaning_produced_empty_fallback_to_raw",
                    page=page.page_number,
                    raw_len=len(page.raw_text),
                )
                cleaned = (page.raw_text or "").strip()
            page.cleaned_text = cleaned
            page.character_count = len(cleaned)
            page.word_count = len(cleaned.split())
            page.has_text = len(cleaned) > 0

        if all(not getattr(p, "has_text", False) for p in pages):
            log.warning(
                "all_pages_empty_after_cleaning",
                raw_total=sum(len(p.raw_text or "") for p in pages),
                cleaned_total=sum(len(getattr(p, "cleaned_text", "") or "") for p in pages),
            )

        # ---- 3. Chunk ----------------------------------------------------------
        await writer.update(current_stage="chunking", progress_percent=55)
        chunks = chunk_document(
            pages,
            chunk_size=int(opts.get("chunk_size", settings.CHUNK_SIZE)),
            overlap=int(opts.get("chunk_overlap", settings.CHUNK_OVERLAP)),
            min_size=int(opts.get("min_chunk_size", settings.MIN_CHUNK_SIZE)),
            max_size=int(opts.get("max_chunk_size", settings.MAX_CHUNK_SIZE)),
        )
        await writer.update(
            total_pages=page_count,
            processed_pages=page_count,
            total_chunks=len(chunks),
            processed_chunks=len(chunks),
        )
        try:
            _write_artifacts(settings, req.manual_id, pages, chunks, 0)
        except Exception:  # noqa: BLE001
            pass

        # ---- 4. Embeddings & Qdrant Indexing -----------------------------------
        await writer.update(current_stage="embedding", progress_percent=65)
        try:
            ollama = OllamaEmbeddingClient(settings)
            await ollama.ping()
            requested_embedding_model = opts.get("embedding_model")
            embedding_model = settings.embedding_model
            if requested_embedding_model and requested_embedding_model != embedding_model:
                log.warning(
                    "embedding_model_option_ignored",
                    requested_embedding_model=requested_embedding_model,
                    active_embedding_model=embedding_model,
                )
            qdrant = new_qdrant_client(settings)

            dimension = await ollama.dimension_probe()
            collection = opts.get("collection_name", settings.QDRANT_MANUAL_COLLECTION)
            await qdrant.ensure_collection(collection, dimension)

            if bool(opts.get("delete_existing", True)):
                await writer.update(current_stage="indexing", progress_percent=80)
                await qdrant.delete_by_manual(collection, req.manual_id)

            points: list[Any] = []
            embedded_chunks: list[dict[str, Any]] = []
            texts = [c["normalized_text"] for c in chunks]
            for start in range(0, len(texts), EMBED_BATCH):
                batch = texts[start : start + EMBED_BATCH]
                try:
                    vectors = await ollama.embed(batch)
                except ServiceError as exc:
                    exc.internal_context.update(
                        {
                            "page_count": page_count,
                            "chunk_count": len(chunks),
                            "failed_at": "embedding",
                        }
                    )
                    if "chunk" not in exc.message.lower():
                        exc.message = (
                            f"{exc.message} (created {len(chunks)} chunks from "
                            f"{page_count} pages before failure)"
                        )
                    raise
                for chunk, vector in zip(chunks[start : start + EMBED_BATCH], vectors, strict=False):
                    if len(vector) != dimension:
                        raise ServiceError(
                            "INTERNAL_SERVER_ERROR",
                            "Embedding dimension mismatch detected during indexing.",
                            internal_context={
                                "page_count": page_count,
                                "chunk_count": len(chunks),
                            },
                        )
                    point_id = manual_chunk_point_id(
                        req.manual_id, chunk["chunk_index"], EMBEDDING_VERSION
                    )
                    chunk["embedding_model"] = embedding_model
                    chunk["embedding_dimension"] = dimension
                    chunk["qdrant_point_id"] = point_id
                    chunk["indexing_status"] = "indexed"
                    payload = build_chunk_payload(
                        manual_id=req.manual_id,
                        manual_title=req.manual.get("title", ""),
                        manual_version=req.manual.get("document_version") or None,
                        manufacturer=req.manual.get("manufacturer") or None,
                        manual_type=req.manual.get("document_type", ""),
                        language=req.manual.get("language", "en"),
                        machine_model_id=req.machine_model_id,
                        chunk=chunk,
                        embedding_model=embedding_model,
                        embedding_version=EMBEDDING_VERSION,
                    )
                    points.append(PointStruct(id=point_id, vector=vector, payload=payload))
                    embedded_chunks.append(chunk)

            try:
                await qdrant.upsert_chunks(collection, points)
                indexed_count = await qdrant.count_by_manual(collection, req.manual_id)
            except ServiceError as exc:
                exc.internal_context.update(
                    {"page_count": page_count, "chunk_count": len(chunks)}
                )
                if "chunk" not in exc.message.lower():
                    exc.message = (
                        f"{exc.message} (created {len(chunks)} chunks from "
                        f"{page_count} pages before failure)"
                    )
                raise
            except Exception as exc:  # noqa: BLE001
                raise ServiceError(
                    "SERVICE_UNAVAILABLE",
                    f"Qdrant indexing failed (created {len(chunks)} chunks from {page_count} pages).",
                    internal_context={
                        "detail": str(exc)[:200],
                        "page_count": page_count,
                        "chunk_count": len(chunks),
                    },
                ) from exc

            await writer.update(
                current_stage="indexing",
                progress_percent=95,
                total_pages=page_count,
                processed_pages=page_count,
                total_chunks=len(chunks),
                processed_chunks=len(chunks),
                embedding_model=embedding_model,
                embedding_dimension=dimension,
            )
        except ServiceError:
            raise
        except Exception as exc:  # noqa: BLE001
            log.exception(
                "manual_processing_embedding_stage_unexpected_error",
                error_type=exc.__class__.__name__,
                page_count=page_count,
                chunk_count=len(chunks),
            )
            raise ServiceError(
                "INTERNAL_SERVER_ERROR",
                "Manual processing failed before indexing.",
                internal_context={
                    "detail": str(exc)[:300],
                    "page_count": page_count,
                    "chunk_count": len(chunks),
                },
            ) from exc

        # ---- 5. Persist artifacts (debugging / reprocessing) -------------------
        _write_artifacts(settings, req.manual_id, pages, chunks, indexed_count)

        # ---- 6. Build the result ----------------------------------------------
        result = {
            "job_id": req.job_id,
            "manual_id": req.manual_id,
            "page_count": page_count,
            "chunk_count": len(chunks),
            "pages": [_page_view(p) for p in pages],
            "chunks": embedded_chunks,
            "extraction_method": "native",
            "embedding_model": embedding_model,
            "embedding_dimension": dimension,
            "qdrant_collection": collection,
            "qdrant_indexed_points": indexed_count,
            "processing_version": (
                f"{opts.get('chunking_version', settings.CHUNKING_VERSION)}-{EMBEDDING_VERSION}"
            ),
        }

        await writer.update(progress_percent=100)
        return result
    finally:
        await writer.close()


def _page_view(page: PageExtraction) -> dict[str, Any]:
    return {
        "page_number": page.page_number,
        "raw_text": page.raw_text,
        "cleaned_text": getattr(page, "cleaned_text", ""),
        "character_count": page.character_count,
        "word_count": page.word_count,
        "has_text": page.has_text,
        "extraction_method": page.extraction_method,
    }


def _write_artifacts(
    settings: Settings,
    manual_id: str,
    pages: list[PageExtraction],
    chunks: list[dict[str, Any]],
    indexed_count: int,
) -> None:
    """Persist extraction/chunk output under <storage>/manuals/<id>/ for debugging."""
    base = settings.manual_storage_root / manual_id
    try:
        (base / "extracted").mkdir(parents=True, exist_ok=True)
        (base / "chunks").mkdir(parents=True, exist_ok=True)
        (base / "logs").mkdir(parents=True, exist_ok=True)
        with (base / "extracted" / "pages.json").open("w", encoding="utf-8") as fh:
            json.dump([_page_view(p) for p in pages], fh, ensure_ascii=False, default=str)
        with (base / "extracted" / "full-text.txt").open("w", encoding="utf-8") as fh:
            for page in pages:
                fh.write(f"\n===== PAGE {page.page_number} =====\n")
                fh.write(page.raw_text)
        with (base / "chunks" / "chunks.json").open("w", encoding="utf-8") as fh:
            json.dump(chunks, fh, ensure_ascii=False, default=str)
        with (base / "logs" / "processing.log").open("w", encoding="utf-8") as fh:
            fh.write(f"indexed_points={indexed_count}\nchunks={len(chunks)}\n")
    except Exception as exc:  # noqa: BLE001 - artifacts are best-effort
        log.warning("artifact_write_failed", error=str(exc)[:200])
