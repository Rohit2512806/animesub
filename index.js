
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { MongoClient } = require("mongodb");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const client = new MongoClient(process.env.MONGO_URI);

let animeCollection;

// ===================================
// CORS CONFIGURATION
// ===================================

const allowedOrigins = [
    "http://localhost:3000",
    "http://127.0.0.1:5500",
    "http://localhost:5500",
    "https://animezone.sbs",
    "https://www.animezone.sbs"
];

app.use(cors({
    origin: function (origin, callback) {

        // Allow requests without Origin (e.g. server-to-server)
        if (!origin || allowedOrigins.includes(origin)) {
            return callback(null, true);
        }

        return callback(new Error("CORS not allowed for this origin"));
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));

app.use(express.json());
app.use(express.static("public"));

// ===================================
// MONGODB CONNECTION
// ===================================

async function connectDB() {

    if (!animeCollection) {

        await client.connect();

        const db = client.db("animeDB");

        animeCollection = db.collection("animes");

        console.log("MongoDB connected successfully");
    }

    return animeCollection;
}

// Ensure database is connected BEFORE API routes
app.use(async (req, res, next) => {

    try {

        await connectDB();

        next();

    } catch (err) {

        console.error("MongoDB connection failed:", err);

        res.status(500).json({
            error: "Database connection failed"
        });
    }

});

// ===================================
// ROOT ROUTE
// ===================================

app.get("/", (req, res) => {

    res.sendFile(path.join(__dirname, "public", "index.html"));

});

// ===================================
// GET ALL ANIME
// ===================================

app.get("/anime", async (req, res) => {

    try {

        const allAnime = await animeCollection
            .find({}, { projection: { _id: 0 } })
            .toArray();

        const sorted = allAnime.sort((a, b) => {

            const aUpdated =
                a.episodes?.[a.episodes.length - 1]?.updatedAt ||
                "1970-01-01T00:00:00Z";

            const bUpdated =
                b.episodes?.[b.episodes.length - 1]?.updatedAt ||
                "1970-01-01T00:00:00Z";

            return new Date(bUpdated) - new Date(aUpdated);

        });

        res.json(sorted);

    } catch (err) {

        console.error(err);

        res.status(500).json({
            error: "Failed to fetch anime."
        });

    }

});

// ===================================
// GET ANIME BY ID
// ===================================

app.get("/anime/:id", async (req, res) => {

    try {

        const id = Number(req.params.id);

        if (!Number.isInteger(id)) {
            return res.status(400).json({ error: "Invalid anime ID" });
        }

        const anime = await animeCollection.findOne(
            { id },
            { projection: { _id: 0 } }
        );

        if (!anime) {
            return res.status(404).json({ error: "Anime not found" });
        }

        res.json(anime);

    } catch (err) {

        console.error(err);

        res.status(500).json({ error: "Failed to fetch anime" });

    }

});

// ===================================
// ADD NEW ANIME
// ===================================

app.post("/anime", async (req, res) => {

    try {

        const {
            title,
            genre,
            imageUrl,
            description,
            releaseDate,
            totalEpisodes,
            episodes
        } = req.body;

        if (!title || !genre || !imageUrl || !description ||
            !releaseDate || !totalEpisodes) {

            return res.status(400).json({
                error: "Missing required fields"
            });

        }

        const lastAnime = await animeCollection
            .find()
            .sort({ id: -1 })
            .limit(1)
            .toArray();

        const newId = lastAnime.length > 0
            ? lastAnime[0].id + 1
            : 1;

        const newAnime = {
            id: newId,
            title,
            genre,
            img: imageUrl,
            description,
            releaseDate,
            totalEpisodes,
            episodes: episodes || []
        };

        await animeCollection.insertOne(newAnime);

        res.json({
            message: "Anime added successfully",
            anime: newAnime
        });

    } catch (err) {

        console.error(err);

        res.status(500).json({ error: "Failed to add anime" });

    }

});

// ===================================
// ADD NEW EPISODE
// ===================================

app.post("/anime/:id/episodes", async (req, res) => {

    try {

        const animeId = Number(req.params.id);

        const {
            episodeNum,
            title,
            videoUrl,
            imageUrl,
            updatedAt
        } = req.body;

        if (!episodeNum || !title || !videoUrl || !imageUrl || !updatedAt) {
            return res.status(400).json({
                error: "Missing episode fields"
            });
        }

        const anime = await animeCollection.findOne({ id: animeId });

        if (!anime) {
            return res.status(404).json({ error: "Anime not found" });
        }

        if ((anime.episodes || []).some(ep =>
            String(ep.episodeNum) === String(episodeNum)
        )) {
            return res.status(400).json({
                error: "Episode number already exists"
            });
        }

        await animeCollection.updateOne(
            { id: animeId },
            {
                $push: {
                    episodes: {
                        episodeNum,
                        title,
                        videoUrl,
                        imageUrl,
                        updatedAt
                    }
                }
            }
        );

        res.json({ message: "Episode added successfully" });

    } catch (err) {

        console.error(err);

        res.status(500).json({ error: "Failed to add episode" });

    }

});

// ===================================
// UPDATE ANIME
// ===================================

app.put("/anime/:id", async (req, res) => {

    try {

        const animeId = Number(req.params.id);
        const updatedData = req.body;

        if (!updatedData.title || !updatedData.img ||
            !updatedData.description) {

            return res.status(400).json({
                error: "Missing fields"
            });

        }

        const existingAnime = await animeCollection.findOne({
            id: animeId
        });

        if (!existingAnime) {
            return res.status(404).json({
                error: "Anime not found"
            });
        }

        const newEpisodes =
            updatedData.episodes || existingAnime.episodes || [];

        const mergedEpisodes = newEpisodes.map(newEp => {

            const oldEp = (existingAnime.episodes || []).find(
                e => String(e.episodeNum) === String(newEp.episodeNum)
            );

            const isModified =
                !oldEp ||
                oldEp.videoUrl !== newEp.videoUrl ||
                oldEp.title !== newEp.title ||
                oldEp.imageUrl !== newEp.imageUrl;

            return {
                ...newEp,
                updatedAt: isModified
                    ? newEp.updatedAt || new Date().toISOString()
                    : oldEp.updatedAt
            };

        });

        await animeCollection.updateOne(
            { id: animeId },
            {
                $set: {
                    title: updatedData.title,
                    genre: updatedData.genre,
                    img: updatedData.img,
                    description: updatedData.description,
                    releaseDate: updatedData.releaseDate,
                    totalEpisodes: updatedData.totalEpisodes,
                    episodes: mergedEpisodes
                }
            }
        );

        res.json({ message: "Anime updated successfully" });

    } catch (err) {

        console.error(err);

        res.status(500).json({ error: "Failed to update anime" });

    }

});

// ===================================
// DELETE ANIME
// ===================================

app.delete("/anime/:id", async (req, res) => {

    try {

        const animeId = Number(req.params.id);

        const result = await animeCollection.deleteOne({
            id: animeId
        });

        if (result.deletedCount === 0) {
            return res.status(404).json({
                error: "Anime not found"
            });
        }

        res.json({
            message: `Anime with ID ${animeId} deleted successfully.`
        });

    } catch (err) {

        console.error(err);

        res.status(500).json({ error: "Failed to delete anime" });

    }

});

// ===================================
// SERVER START
// ===================================

// Render / Node server
if (require.main === module) {

    connectDB()
        .then(() => {

            app.listen(PORT, () => {
                console.log(`Server running on port ${PORT}`);
            });

        })
        .catch(err => {
            console.error("Server startup failed:", err);
            process.exit(1);
        });

}

module.exports = app;
