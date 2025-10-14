// E:\ChatterSync\server.js - GUARANTEED LAUNCH VERSION

require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const http = require('http'); 
const cors = require('cors');
const { Server } = require("socket.io"); 
const bcrypt = require('bcryptjs'); 
const jwt = require('jsonwebtoken');

// --- Imports ---
const Message = require('./models/Message'); 
const User = require('./models/User');

const app = express();
const server = http.createServer(app); 
const PORT = process.env.PORT || 5000;

// --- CRITICAL HARD-CODED CONFIGURATION ---
// The connection string is placed directly here to bypass the .env reading error.
const MONGO_URI_ATLAS = "mongodb+srv://srivishnu2511_db_user:FZIU3rqVrSrndeyn@cluster0.ddznw4n.mongodb.net/chatter_db?retryWrites=true&w=majority&appName=Cluster0"; 

// JWT_SECRET is loaded from .env, but we provide a fallback for stability.
const JWT_SECRET = process.env.JWT_SECRET || 'a-fallback-secret-for-expo-12345'; 
// ----------------------------------------


// --- Express Middleware ---
app.use(cors({
    origin: "http://localhost:3000", 
    methods: ["GET", "POST"]
}));
app.use(express.json());

// 1. Initialize Socket.io
const io = new Server(server, {
    cors: {
        origin: "http://localhost:3000",
        methods: ["GET", "POST"],
    },
});

// 2. Database Connection
// Mongoose connection will now use the hard-coded URI above.
mongoose.connect(MONGO_URI_ATLAS)
    .then(() => console.log('✅ MongoDB Atlas connected successfully. Server is stable!'))
    .catch(err => {
        console.error('❌ FATAL ERROR: MongoDB connection failed. URI/Whitelisting is likely the issue.');
        console.error(err);
        process.exit(1);
    });

// === Authentication Routes (rest of logic remains the same) ===

// SIGNUP Route
app.post('/api/auth/signup', async (req, res) => {
    const { username, name, password } = req.body;
    try {
        let user = await User.findOne({ username });
        if (user) {
            return res.status(400).json({ msg: 'User already exists' });
        }
        
        user = new User({ username, name, password });
        const salt = await bcrypt.genSalt(10);
        user.password = await bcrypt.hash(password, salt);
        await user.save();

        const payload = { user: { id: user.id, name: user.name, username: user.username } };
        jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' }, (err, token) => {
            if (err) throw err;
            res.json({ token, name: user.name, username: user.username });
        });
    } catch (err) {
        console.error("Signup error:", err.message);
        res.status(500).send('Server error during signup');
    }
});

// LOGIN Route
app.post('/api/auth/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        let user = await User.findOne({ username });
        if (!user) {
            return res.status(400).json({ msg: 'Invalid Credentials' });
        }
        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ msg: 'Invalid Credentials' });
        }
        
        const payload = { user: { id: user.id, name: user.name, username: user.username } };
        jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' }, (err, token) => {
            if (err) throw err;
            res.json({ token, name: user.name, username: user.username });
        });
    } catch (err) {
        console.error("Login error:", err.message);
        res.status(500).send('Server error during login');
    }
});


// === API Routes for Message History ===
app.get('/api/messages/:roomName', async (req, res) => {
    try {
        const messages = await Message.find({ room: req.params.roomName }).sort({ timestamp: 1 });
        res.status(200).json(messages);
    } catch (error) {
        console.error("History retrieval error:", error.message);
        res.status(500).json({ error: 'Failed to retrieve messages.' });
    }
});


// === Socket.io Real-Time Handler (The Core) ===
io.on('connection', (socket) => {
    socket.on('join_room', (roomName) => {
        socket.join(roomName);
    });

    socket.on('send_message', async (data) => {
        if (!data.user || !data.text || !data.room) return; 
        
        const newMessage = new Message(data);
        await newMessage.save();

        io.to(data.room).emit('receive_message', newMessage); 
    });

    socket.on('disconnect', () => {
        // Logic to handle user departure
    });
});


// Start Server
server.listen(PORT, () => console.log(`Server listening on port ${PORT}`));