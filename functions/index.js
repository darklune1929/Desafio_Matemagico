const {onRequest} = require("firebase-functions/v2/https");
const admin = require("firebase-admin");

admin.initializeApp();
const db = admin.firestore();

// --- FUNCIÓN PARA LOGIN / OBTENER JUGADOR
exports.getPlayer = onRequest({cors: true}, async (req, res) => {
    let nickname = req.query.nickname; // Lo recibimos como una variable mutable

    if (!nickname || nickname.trim() === "") {
        return res.status(400).send("Nickname es requerido.");
    }

    // 1. Convertir todo a minúsculas, 2. Poner la primera letra en mayúscula.
    nickname = nickname.toLowerCase().charAt(0).toUpperCase() + nickname.slice(1).toLowerCase();
    // -------------------------

    const playersRef = db.collection("playerProgress");
    const snapshot = await playersRef.where("nickname", "==", nickname).limit(1).get();

    if (snapshot.empty) {
        // Jugador no encontrado -> lo creamos con el nickname ya formateado
        const newPlayerData = {
            nickname: nickname, // Usamos el nickname normalizado
            totalStars: 0,
            progresoNiveles: Array(15).fill(0),
        };
        const newPlayerDoc = await playersRef.add(newPlayerData);
        res.status(200).json({ id: newPlayerDoc.id, ...newPlayerData });
    } else {
        // Jugador encontrado -> devolvemos sus datos
        const doc = snapshot.docs[0];
        res.status(200).json({ id: doc.id, ...doc.data() });
    }
});

// --- FUNCIÓN PARA GUARDAR PROGRESO (con validación robusta) ---
exports.saveProgress = onRequest({cors: true}, async (req, res) => {
    const docId = req.query.id;
    const dataFromConstruct = req.body;

    if (!docId) {
        return res.status(400).send("ID de jugador es requerido.");
    }

    // Lógica de transformación y validación
    let stars = 0;
    if (dataFromConstruct.totalStars !== undefined && !isNaN(Number(dataFromConstruct.totalStars))) {
        stars = Number(dataFromConstruct.totalStars);
    }

    let progress = [];
    try {
        const progresoData = JSON.parse(dataFromConstruct.progresoNiveles);
        if (progresoData && progresoData.c2array) {
            progress = progresoData.data.map(item => item[0][0]);
        }
    } catch (e) {
        progress = []; // Si falla, usamos un array vacío
    }

    const dataToUpdate = {
        totalStars: stars,
        progresoNiveles: progress,
        lastUpdate: admin.firestore.FieldValue.serverTimestamp()
    };
    
    const playerRef = db.collection("playerProgress").doc(docId);
    
    try {
        await playerRef.set(dataToUpdate, { merge: true });
        res.status(200).send("Progreso guardado.");
    } catch (error) {
        console.error("Error al actualizar:", error);
        res.status(500).send("Error interno del servidor.");
    }
});

// --- FUNCIÓN PARA OBTENER EL LEADERBOARD ---
exports.getLeaderboard = onRequest({cors: true}, async (req, res) => {
    try {
        const playersRef = db.collection("playerProgress");
        
        const snapshot = await playersRef
            .orderBy("totalStars", "desc")
            .orderBy("lastUpdate", "asc")  
            .limit(20)                     
            .get();

        const leaderboard = [];
        snapshot.forEach(doc => {
            const data = doc.data();
            leaderboard.push({
                nickname: data.nickname,
                totalStars: data.totalStars
            });
        });

        res.status(200).json(leaderboard);

    } catch (error) {
        console.error("Error al obtener el leaderboard:", error);
        res.status(500).send("Error interno del servidor.");
    }
});

// --- FUNCIÓN PARA OBTENER LOS DATOS DE UN NIVEL ALEATORIO POR TIPO Y DIFICULTAD ---
exports.getLevelData = onRequest({cors: true}, async (req, res) => {
    // Recibimos los parámetros desde la URL
    const tipoPuzzle = req.query.tipoPuzzle;
    const dificultad = req.query.dificultad;

    if (!tipoPuzzle || !dificultad) {
        return res.status(400).send("tipoPuzzle y dificultad son requeridos.");
    }

    try {
        const levelsRef = db.collection("levels");
        
        // Creamos una consulta con múltiples "where"
        const snapshot = await levelsRef
            .where("tipoPuzzle", "==", tipoPuzzle)
            .where("dificultad", "==", dificultad)
            .get();

        if (snapshot.empty) {
            return res.status(404).send(`No se encontraron niveles para tipo=${tipoPuzzle} y dificultad=${dificultad}.`);
        }

        // --- LÓGICA DE ALEATORIEDAD ---
        const levels = [];
        snapshot.forEach(doc => {
            levels.push(doc.data());
        });

        // Elegimos un índice aleatorio del array de resultados
        const randomIndex = Math.floor(Math.random() * levels.length);
        const randomLevel = levels[randomIndex];
        // ---------------------------------
        // --- ¡NUEVA LÓGICA DE ORDENAMIENTO CONDICIONAL! ---
        if (randomLevel.tipoPuzzle === "balanza" && Array.isArray(randomLevel.pesosDisponibles)) {
            // Si cumple, ordenamos el array de mayor a menor
            randomLevel.pesosDisponibles.sort((a, b) => b - a);
        }

        res.status(200).json(randomLevel);

    } catch (error) {
        console.error("Error al obtener datos del nivel:", error);
        res.status(500).send("Error interno del servidor.");
    }
});

// --- FUNCIÓN PARA CREAR UN NUEVO NIVEL EN LA BASE DE DATOS ---
exports.createLevel = onRequest({cors: true}, async (req, res) => {
    // Solo permitimos peticiones POST para crear
    if (req.method !== 'POST') {
        return res.status(405).send('Method Not Allowed');
    }

    const levelData = req.body;

    // --- Validación básica de los datos recibidos ---
    if (!levelData.tipoPuzzle || !levelData.dificultad || !levelData.instruccion) {
        return res.status(400).send("Faltan campos requeridos (tipoPuzzle, dificultad, instruccion).");
    }

    try {
        const levelsRef = db.collection("levels");
        
        // Creamos un nuevo documento. Firestore generará un ID automático.
        const newLevelDoc = await levelsRef.add(levelData);

        console.log(`Nuevo nivel creado con ID: ${newLevelDoc.id}`);
        res.status(201).json({ message: "Nivel creado con éxito.", id: newLevelDoc.id });

    } catch (error) {
        console.error("Error al crear el nivel:", error);
        res.status(500).send("Error interno del servidor al crear el nivel.");
    }
});