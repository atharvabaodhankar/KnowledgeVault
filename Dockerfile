# Stage 1: Build the React frontend
FROM node:20-alpine AS build
WORKDIR /app/frontend

# Copy package files and install dependencies
COPY frontend/package*.json .
RUN npm install

# Copy the rest of the frontend source code and build it
COPY frontend/ .
RUN npm run build

# Stage 2: Build the Python backend and serve
FROM python:3.11-slim
WORKDIR /app

# Install system dependencies (needed for compiling C++ extensions in some AI packages)
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

# Copy requirements and install Python dependencies
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Copy the backend source code
COPY . .

# Copy the compiled React website from Stage 1 into the container
COPY --from=build /app/frontend/dist /app/frontend/dist

# Expose the port FastAPI will run on
EXPOSE 8000

# Start FastAPI
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
