/*
 * BLiPP WROOM DASHBOARD JS
 * STABLE & CLEAN VERSION
 */

class BLiPPDashboard {
    constructor() {
        // ================= CONNECTION =================
        this.ws = null;
        this.connected = false;
        this.btDevice = null;
        this.btChar = null;
        this.mode = "wifi";

        // ================= MAP =================
        this.map = null;
        this.deviceMarker = null;
        this.deviceTrail = null;
        this.trailCoords = [];

        // ================= CHART =================
        this.chart = null;
        this.chartData = { labels: [], battery: [], signal: [] };

        // ================= USER LOCATION =================
        this.userLat = null;
        this.userLng = null;

        // ================= FIREBASE =================
        this.firebaseConfig = {
            apiKey: "AIzaSyCVlIr1aTD0AszFN6sZizvFm-AeJ1_lztQ",
            authDomain: "blipp-wroom.firebaseapp.com",
            databaseURL: "https://blipp-wroom-default-rtdb.asia-southeast1.firebasedatabase.app",
            projectId: "blipp-wroom",
            storageBucket: "blipp-wroom.appspot.com",
            messagingSenderId: "747281726071",
            appId: "1:747281726071:web:9dc8d14ec89ab863032472"
        };
        this.firebaseApp = null;
        this.db = null;

        this.init();
    }

    // ================= INIT =================
    init() {
        this.initMap();
        this.initChart();
        this.getUserLocation();
        this.bindUI();
        this.initFirebase();
        this.autoStatusRequest();
    }

    bindUI() {
        document.getElementById('connectbtn')
            .addEventListener('click', () => this.connect());

        document.getElementById('wifiMode')
            .addEventListener('click', () => this.setMode("wifi"));

        document.getElementById('btMode')
            .addEventListener('click', () => this.setMode("bluetooth"));

        document.querySelectorAll('.ctrl-btn').forEach(btn =>
            btn.addEventListener('click', () => this.sendCommand(btn.dataset.cmd))
        );
    }

    setMode(mode) {
        this.mode = mode;

        document.getElementById('wifiMode').classList.toggle('active', mode === "wifi");
        document.getElementById('btMode').classList.toggle('active', mode === "bluetooth");

        this.updateConnectionUI(false);
    }

    // ================= MAP =================
    initMap() {
        this.map = L.map('map').setView([14.8136, 121.0450], 15);

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(this.map);

        this.deviceMarker = L.circleMarker([14.8136, 121.0450], {
            radius: 12, fillColor: '#00ff88', color: '#fff', weight: 3, fillOpacity: 0.8
        }).addTo(this.map);

        this.deviceTrail = L.polyline([], { color: '#ff5500', weight: 3, opacity: 0.7 }).addTo(this.map);
    }

    updateLocation(lat, lng) {
        const pos = [lat, lng];

        this.deviceMarker.setLatLng(pos);
        this.trailCoords.push(pos);
        this.deviceTrail.setLatLngs(this.trailCoords);

        if (this.trailCoords.length > 200) this.trailCoords.shift();
        this.map.panTo(pos, { animate: true, duration: 0.5 });
        this.updateDistance(lat, lng);
    }

    // ================= FIREBASE =================
    initFirebase() {
        // Initialize Firebase once
        this.firebaseApp = firebase.initializeApp(this.firebaseConfig);
        this.db = firebase.database();
        console.log("✅ Firebase initialized");

        this.listenToFirebase();
    }

    listenToFirebase() {
        const ref = this.db.ref('blipp_device/locations');

        // Load history
        ref.once('value', snapshot => {
            const data = snapshot.val();
            if (!data) return;

            this.trailCoords = [];
            Object.values(data).forEach(item => {
                if (item.lat && item.lng) this.trailCoords.push([item.lat, item.lng]);
            });

            if (this.trailCoords.length > 0) {
                this.deviceTrail.setLatLngs(this.trailCoords);
                const last = this.trailCoords[this.trailCoords.length - 1];
                this.deviceMarker.setLatLng(last);
                this.map.panTo(last);
            }
        });

        // Real-time updates
        ref.limitToLast(1).on('child_added', snapshot => {
            const item = snapshot.val();
            if (!item) return;
            this.updateLocation(item.lat, item.lng);
        });
    }

    // ================= CONNECTION =================
    connect() {
        if (this.connected) return this.disconnect();
        if (this.mode === "wifi") this.connectWiFi();
        else this.connectBluetooth();
    }

    disconnect() {
        if (this.ws) this.ws.close();
        if (this.btDevice?.gatt?.connected) this.btDevice.gatt.disconnect();
        this.connected = false;
        this.updateConnectionUI(false);
    }

    connectWiFi() {
        this.ws = new WebSocket('ws://192.168.4.1:81');

        this.ws.onopen = () => {
            this.connected = true;
            this.updateConnectionUI(true);
            this.requestStatus();
        };

        this.ws.onmessage = e => this.handleMessage(e.data);

        this.ws.onclose = () => {
            this.connected = false;
            this.updateConnectionUI(false);
            setTimeout(() => this.connectWiFi(), 3000);
        };
    }

    async connectBluetooth() {
        try {
            this.btDevice = await navigator.bluetooth.requestDevice({
                filters: [{ services: ['0000ffe0-0000-1000-8000-00805f9b34fb'] }]
            });

            const server = await this.btDevice.gatt.connect();
            const service = await server.getPrimaryService('0000ffe0-0000-1000-8000-00805f9b34fb');
            this.btChar = await service.getCharacteristic('0000ffe1-0000-1000-8000-00805f9b34fb');

            this.connected = true;
            this.updateConnectionUI(true);

            await this.btChar.startNotifications();
            this.btChar.addEventListener('characteristicvaluechanged', e => {
                const data = new TextDecoder().decode(e.target.value);
                this.handleMessage(data);
            });
        } catch (e) {
            console.error("Bluetooth error:", e);
        }
    }

    // ================= COMMAND =================
    sendCommand(cmd) {
        if (!this.connected) return;
        if (this.mode === "wifi" && this.ws.readyState === WebSocket.OPEN) this.ws.send(cmd);
        if (this.mode === "bluetooth" && this.btChar) this.btChar.writeValue(new TextEncoder().encode(cmd));
    }

    requestStatus() {
        this.sendCommand("STATUS");
    }

    autoStatusRequest() {
        setInterval(() => { if (this.connected) this.requestStatus(); }, 2000);
    }

    // ================= DATA =================
    handleMessage(data) {
        let msg;
        try { msg = JSON.parse(data); } catch { return; }

        const now = new Date().toLocaleTimeString();

        if (msg.battery !== undefined) {
            document.getElementById('battvalue').textContent = msg.battery.toFixed(2) + "V";
            document.getElementById('battbar').style.width = ((msg.battery - 3.0) / 1.2 * 100) + "%";
            this.chartData.labels.push(now);
            this.chartData.battery.push(msg.battery);
        }

        if (msg.rssi !== undefined) {
            document.getElementById('signalval').textContent = msg.rssi + " dBm";
            this.chartData.signal.push(msg.rssi);
        }

        if (msg.alert !== undefined) document.getElementById('alertstatus').textContent = msg.alert ? "ON" : "OFF";
        if (msg.lat !== undefined && msg.lng !== undefined) this.updateLocation(msg.lat, msg.lng);

        if (this.chartData.labels.length > 10) {
            this.chartData.labels.shift();
            this.chartData.battery.shift();
            this.chartData.signal.shift();
        }

        this.chart.update();
    }

    // ================= CHART =================
    initChart() {
        const ctx = document.getElementById('statsChart');
        this.chart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: this.chartData.labels,
                datasets: [
                    { label: 'Battery', data: this.chartData.battery, borderColor: 'green', fill: false },
                    { label: 'Signal', data: this.chartData.signal, borderColor: 'blue', fill: false }
                ]
            },
            options: { animation: { duration: 0 }, responsive: true }
        });
    }

    // ================= DISTANCE =================
    getUserLocation() {
        navigator.geolocation.getCurrentPosition(pos => {
            this.userLat = pos.coords.latitude;
            this.userLng = pos.coords.longitude;
        });
    }

    updateDistance(lat, lng) {
        if (!this.userLat) return;
        const R = 6371e3;
        const φ1 = this.userLat * Math.PI / 180;
        const φ2 = lat * Math.PI / 180;
        const Δφ = (lat - this.userLat) * Math.PI / 180;
        const Δλ = (lng - this.userLng) * Math.PI / 180;

        const a = Math.sin(Δφ / 2) ** 2 +
                  Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
        const d = R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));

        document.getElementById('distance').textContent =
            d < 1000 ? Math.round(d) + " m" : (d / 1000).toFixed(2) + " km";
    }

    // ================= UI =================
    updateConnectionUI(state) {
        document.getElementById('statustext').textContent = state ? "Connected" : "Disconnected";
        document.getElementById('statusdot').classList.toggle('connected', state);
        document.getElementById('connstatus').textContent = state ? "Live" : "Offline";
        document.getElementById('ipinfo').textContent =
            state ? (this.mode === "wifi" ? "(192.168.4.1:81)" : "(Bluetooth)") : "";
    }
}

// ================= START =================
const dashboard = new BLiPPDashboard();