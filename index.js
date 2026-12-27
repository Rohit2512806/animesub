
require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { MongoClient } = require("mongodb");
const path = require("path");

const app = express();

const PORT = process.env.PORT || 3000;

if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is missing in environment variables");
}

const client = new MongoClient(process.env.MONGO_URI);

let animeCollection;
let dbPromise;

app.use(cors({
    origin: [
        "http://localhost:3000",
        "http://localhost:5500",
        "https://animezones-64tp.onrender.com",
        "https://animezone.sbs",
        "https://animesub.vercel.app"
    ]
}));

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// MongoDB connection
async function connectDB() {
    if (animeCollection) {
        return animeCollection;
    }

    if (!dbPromise) {
        dbPromise = client.connect()
            .then(() => {
                const db = client.db("animeDB");
                animeCollection = db.collection("animes");

                console.log("MongoDB connected successfully");

                return animeCollection;
            })
            .catch(error => {
                dbPromise = null;
                console.error("MongoDB connection failed:", error);
                throw error;
            });
    }

    return dbPromise;
}

// IMPORTANT: Database middleware BEFORE API routes
app.use(async (req, res, next) => {
    try {
        await connectDB();
        next();
    } catch (error) {
        res.status(500).json({
            error: "Database connection failed"
        });
    }
});

// Root route
app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "index.html"));
});

// Get all anime
app.get("/anime", async (req, res) => {
    try {
        const allAnime = await animeCollection
            .find({}, { projection: { _id: 0 } })
            .toArray();

        allAnime.sort((a, b) => {
            const aUpdated =
                a.episodes?.[a.episodes.length - 1]?.updatedAt ||
                "1970-01-01T00:00:00Z";

            const bUpdated =
                b.episodes?.[b.episodes.length - 1]?.updatedAt ||
                "1970-01-01T00:00:00Z";

            return new Date(bUpdated) - new Date(aUpdated);
        });

        res.json(allAnime);

    } catch (error) {
        console.error("Fetch anime error:", error);

        res.status(500).json({
            error: "Failed to fetch anime."
        });
    }
});

// Get anime by ID
app.get("/anime/:id", async (req, res) => {
    try {
        const id = parseInt(req.params.id);

        const anime = await animeCollection.findOne(
            { id },
            { projection: { _id: 0 } }
        );

        if (!anime) {
            return res.status(404).json({
                error: "Anime not found"
            });
        }

        res.json(anime);

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to fetch anime" });
    }
});

// Add anime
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

        if (!title || !genre || !imageUrl ||
            !description || !releaseDate || !totalEpisodes) {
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

    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Failed to add anime" });
    }
});

// Add episode
app.post("/anime/:id/episodes", async (req, res) => {
    try {
        const animeId = parseInt(req.params.id);

        const {
            episodeNum,
            title,
            videoUrl,
            imageUrl,
            updatedAt
        } = req.body;

        if (!episodeNum || !title || !videoUrl ||
            !imageUrl || !updatedAt) {
            return res.status(400).json({
                error: "Missing episode fields"
            });
        }

        const anime = await animeCollection.findOne({
            id: animeId
        });

        if (!anime) {
            return res.status(404).json({
                error: "Anime not found"
            });
        }

        if (anime.episodes?.some(ep =>
            ep.episodeNum === episodeNum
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

        res.json({
            message: "Episode added successfully"
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: "Failed to add episode"
        });
    }
});

// Update anime
app.put("/anime/:id", async (req, res) => {
    try {
        const animeId = parseInt(req.params.id);
        const updatedData = req.body;

        if (!updatedData.title ||
            !updatedData.img ||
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
            const oldEp = existingAnime.episodes?.find(
                e => e.episodeNum === newEp.episodeNum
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

        res.json({
            message: "Anime updated successfully"
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: "Failed to update anime"
        });
    }
});

// Delete anime
app.delete("/anime/:id", async (req, res) => {
    try {
        const animeId = parseInt(req.params.id);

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

    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: "Failed to delete anime"
        });
    }
});

// Vercel export
module.exports = app;

// Local development
if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Server running on port ${PORT}`);
    });
}
