require("dotenv").config();
const express = require("express");
const multer = require("multer");
const cors = require("cors");
const { v4: uuidv4 } = require("uuid");
const { BlobServiceClient } = require("@azure/storage-blob");
const { TableClient } = require("@azure/data-tables");

const app = express();
app.use(cors());
app.use(express.static("public"));

const blobServiceClient = BlobServiceClient.fromConnectionString(
  process.env.AZURE_STORAGE_CONNECTION_STRING
);
const containerClient = blobServiceClient.getContainerClient("photos");

const tableClient = TableClient.fromConnectionString(
  process.env.AZURE_STORAGE_CONNECTION_STRING,
  "photos"
);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

app.post("/api/upload", upload.single("photo"), async (req, res) => {
  try {
    const file = req.file;
    const title = req.body.title || "Untitled";
    if (!file) return res.status(400).json({ error: "No file uploaded" });
    const blobName = uuidv4() + "-" + file.originalname;
    const blockBlobClient = containerClient.getBlockBlobClient(blobName);
    await blockBlobClient.upload(file.buffer, file.size, {
      blobHTTPHeaders: { blobContentType: file.mimetype },
    });
    const photoEntity = {
      partitionKey: "photos",
      rowKey: uuidv4(),
      title: title,
      imageUrl: blockBlobClient.url,
      fileName: blobName,
      uploadDate: new Date().toISOString(),
    };
    await tableClient.createEntity(photoEntity);
    console.log("Uploaded:", title);
    res.json({ success: true, photo: photoEntity });
  } catch (error) {
    console.error("Upload error:", error.message);
    res.status(500).json({ error: "Upload failed: " + error.message });
  }
});

app.get("/api/photos", async (req, res) => {
  try {
    const photos = [];
    const entities = tableClient.listEntities({
      queryOptions: { filter: "PartitionKey eq 'photos'" },
    });
    for await (const entity of entities) {
      photos.push({
        id: entity.rowKey,
        title: entity.title,
        imageUrl: entity.imageUrl,
        fileName: entity.fileName,
        uploadDate: entity.uploadDate,
      });
    }
    photos.sort((a, b) => new Date(b.uploadDate) - new Date(a.uploadDate));
    res.json(photos);
  } catch (error) {
    console.error("Fetch error:", error.message);
    res.status(500).json({ error: "Failed to fetch photos: " + error.message });
  }
});

app.delete("/api/photos/:id/:fileName", async (req, res) => {
  try {
    const { id, fileName } = req.params;
    await containerClient.getBlockBlobClient(fileName).delete();
    await tableClient.deleteEntity("photos", id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: "Delete failed: " + error.message });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("================================");
  console.log("  PhotoDrop server is running!");
  console.log("  Open: http://localhost:" + PORT);
  console.log("================================");
});
