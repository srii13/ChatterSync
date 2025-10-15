// E:\ChatterSync\server.js - FINAL COMPLETE AND STABLE VERSION

// Load environment variables (even if it fails, the URI is hardcoded below)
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

// --- CRITICAL CONFIGURATION (Hard-coded for stability) ---
const JWT_SECRET = process.env.JWT_SECRET || 'a-fallback-secret-for-expo-12345'; 

// The MongoDB Atlas connection string is placed directly here to guarantee server launch.
const MONGO_URI_ATLAS = "mongodb+srv://srivishnu2511_db_user:FZIU3rqVrSrndeyn@cluster0.ddznw4n.mongodb.net/chatter_db?retryWrites=true&w=majority&appName=Cluster0"; 
// ----------------------------------------

// --- Global State for Online Users ---
// Maps MongoDB User ID to Socket ID
const onlineUsers = new Map(); 
const ALLOWED_ORIGINS = ["http://localhost:3000", "http://localhost:3001"]; // Allow both ports

// --- Express Middleware ---
app.use(cors({
    origin: ALLOWED_ORIGINS,
    methods: ["GET", "POST", "DELETE"] 
}));
app.use(express.json());

// 1. Initialize Socket.io
const io = new Server(server, {
    cors: {
        origin: ALLOWED_ORIGINS,
        methods: ["GET", "POST"],
    },
});

// 2. Database Connection
mongoose.connect(MONGO_URI_ATLAS)
    .then(() => console.log('✅ MongoDB Atlas connected successfully. Server is stable!'))
    .catch(err => {
        console.error('❌ FATAL ERROR: MongoDB connection failed. Please check the hard-coded URI and Atlas IP Whitelist.');
        console.error(err);
        process.exit(1);
    });

// === Authentication Routes ===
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
            res.json({ token, name: user.name, username: user.username, id: user.id }); 
        });
    } catch (err) {
        console.error("Signup error:", err.message);
        res.status(500).send('Server error during signup');
    }
});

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
            res.json({ token, name: user.name, username: user.username, id: user.id }); 
        });
    } catch (err) {
        console.error("Login error:", err.message);
        res.status(500).send('Server error during login');
    }
});

// === API Routes for User/Message Management ===

// User Search Route (Filters by query and excludes current user)
app.get('/api/users/search/:username', async (req, res) => {
    const query = req.params.username;
    const excludeUsername = req.query.exclude; 
    
    try {
        const users = await User.find({ 
            username: { $regex: '^' + query, $options: 'i' },
            username: { $ne: excludeUsername } 
        }).select('username name _id'); 

        // Add online status to search results
        const usersWithStatus = users.map(user => ({
            ...user.toObject(),
            isOnline: onlineUsers.has(user._id.toString()) 
        }));
        
        res.json(usersWithStatus);
    } catch (err) {
        console.error("User search error:", err);
        res.status(500).send('Server error during user search');
    }
});

// Message History Route
app.get('/api/messages/:conversationId', async (req, res) => {
    try {
        const messages = await Message.find({ conversationId: req.params.conversationId })
                                    .sort({ timestamp: 1 });
        res.status(200).json(messages);
    } catch (error) {
        console.error('History retrieval error:', error.message);
        res.status(500).json({ error: 'Failed to retrieve messages.' });
    }
});

// NEW ROUTE: Delete Message
app.delete('/api/messages/:messageId', async (req, res) => {
    try {
        const result = await Message.findByIdAndDelete(req.params.messageId);
        if (!result) return res.status(404).json({ msg: "Message not found" });

        // Broadcast deletion event to all clients in the conversation
        io.to(result.conversationId).emit('message_deleted', req.params.messageId);

        res.json({ msg: "Message deleted successfully" });
    } catch (error) {
        console.error("Deletion error:", error.message);
        res.status(500).send('Server error during message deletion');
    }
});


// === Socket.io Real-Time Handler (The Core) ===

// Helper to broadcast updated online list to ALL users
const broadcastOnlineStatus = () => {
    const onlineIds = Array.from(onlineUsers.keys());
    io.emit('online_users', onlineIds);
};

io.on('connection', (socket) => {
    let currentUserId = null; 

    // User connects and registers their online status
    socket.on('register_online', (userId) => {
        currentUserId = userId;
        onlineUsers.set(userId, socket.id);
        broadcastOnlineStatus(); 
    });

    // User joins a private conversation room
    socket.on('join_conversation', (conversationId) => {
        socket.join(conversationId);
    });
    
    // Typing Indicator Logic
    socket.on('typing_start', ({ conversationId, username }) => {
        socket.to(conversationId).emit('typing_status', { username, isTyping: true });
    });

    socket.on('typing_stop', ({ conversationId, username }) => {
        socket.to(conversationId).emit('typing_status', { username, isTyping: false });
    });

    // Message Sending
    socket.on('send_message', async (data) => {
        if (!data.user || !data.text || !data.conversationId) return; 
        
        const newMessage = new Message(data);
        await newMessage.save();

        io.to(data.conversationId).emit('receive_message', newMessage); 
    });
    
    // User disconnects
    socket.on('disconnect', () => {
        if (currentUserId) {
            onlineUsers.delete(currentUserId);
            broadcastOnlineStatus(); 
        }
    });
});


// Start Server
server.listen(PORT, () => console.log(`Server listening on port ${PORT}`));