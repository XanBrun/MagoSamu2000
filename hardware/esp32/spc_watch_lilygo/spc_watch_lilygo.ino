/**
 * SPC – Sistema Profesional de Conexión
 * Dispositivo: LilyGO T-Watch 2020 V1
 * Display:     240x240 TFT ST7789
 * Procesador:  ESP32
 *
 * Dependencias:
 *   - TTGO TWatch Library (https://github.com/Xinyuan-LilyGO/TTGO_TWatch_Library)
 *   - ArduinoJson (v6+)
 *
 * Comunicación: Serial o WiFi UDP
 * Protocolo: JSON newline-delimited
 */

#include <Arduino.h>
#include <ArduinoJson.h>
#include <WiFi.h>
#include <WiFiUdp.h>

// ============ T-WATCH LIBRARY ============
// Instalar: https://github.com/Xinyuan-LilyGO/TTGO_TWatch_Library
#include <TTGO.h>

TTGOClass *watch;
TFT_eSPI *tft;

// ============ CONFIGURACIÓN WiFi UDP ============
#define USE_WIFI_UDP    false    // true = WiFi UDP, false = Serial
#define WIFI_SSID       "TU_WIFI"
#define WIFI_PASSWORD   "TU_PASSWORD"
#define UDP_PORT        4210

WiFiUDP udp;
char udpBuffer[512];

// ============ COLORES TFT 240x240 ============
#define COL_BG       TFT_BLACK
#define COL_GOLD     0xFCA0    // Dorado
#define COL_WHITE    TFT_WHITE
#define COL_GRAY     0x8410
#define COL_RED      TFT_RED
#define COL_GREEN    TFT_GREEN
#define COL_DIMGRAY  0x4208
#define COL_DARKBG   0x0821

// ============ DIMENSIONES T-WATCH ============
#define SCREEN_W  240
#define SCREEN_H  240
#define CENTER_X  120
#define CENTER_Y  120
#define MARGIN    12

// ============ ESTADO ============
struct WatchData {
  String type;
  String cardCode;
  int    cardIndex;
  String mode;
  String nombre;
  String subInfo;
  float  lat;
  float  lng;
  String bookText;
  bool   hasData;
};

WatchData currentData;
String serialBuffer = "";
bool screenNeedsUpdate = false;
unsigned long lastUpdateTime = 0;
unsigned long lastPingTime = 0;

// ============ SETUP ============
void setup() {
  Serial.begin(115200);
  
  // Inicializar T-Watch
  watch = TTGOClass::getWatch();
  watch->begin();
  watch->openBL();
  
  tft = watch->tft;
  tft->fillScreen(COL_BG);
  tft->setTextFont(4);
  tft->setTextColor(COL_GOLD, COL_BG);
  
  showSplash();
  delay(2000);
  
  // WiFi UDP (opcional)
  if (USE_WIFI_UDP) {
    setupWiFi();
  }
  
  showIdle();
  currentData.hasData = false;
  
  Serial.println("{\"status\":\"ready\",\"device\":\"lilygo-twatch\"}");
}

// ============ LOOP ============
void loop() {
  // Serial
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n') {
      if (serialBuffer.length() > 2) {
        processMessage(serialBuffer);
      }
      serialBuffer = "";
    } else if (c != '\r') {
      serialBuffer += c;
      if (serialBuffer.length() > 512) serialBuffer = "";
    }
  }
  
  // WiFi UDP
  if (USE_WIFI_UDP) {
    int packetSize = udp.parsePacket();
    if (packetSize > 0) {
      int len = udp.read(udpBuffer, sizeof(udpBuffer) - 1);
      udpBuffer[len] = '\0';
      processMessage(String(udpBuffer));
    }
  }
  
  // Actualizar pantalla
  if (screenNeedsUpdate) {
    screenNeedsUpdate = false;
    renderScreen();
  }
  
  // Ping
  unsigned long now = millis();
  if (now - lastPingTime > 10000) {
    lastPingTime = now;
    Serial.println("{\"status\":\"alive\"}");
  }
  
  // Gesture / Touch (botón lateral T-Watch)
  // watch->power->readIRQ();
  
  delay(10);
}

// ============ WiFi SETUP ============
void setupWiFi() {
  tft->fillScreen(COL_BG);
  tft->setTextColor(COL_GOLD, COL_BG);
  tft->setTextFont(2);
  tft->setCursor(10, 100);
  tft->print("WiFi...");
  
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    delay(500);
    attempts++;
  }
  
  if (WiFi.status() == WL_CONNECTED) {
    udp.begin(UDP_PORT);
    tft->setCursor(10, 120);
    tft->setTextColor(COL_GREEN, COL_BG);
    tft->print("WiFi OK: ");
    tft->print(WiFi.localIP());
    delay(1500);
  } else {
    tft->setCursor(10, 120);
    tft->setTextColor(COL_RED, COL_BG);
    tft->print("Sin WiFi (Serial)");
    delay(1500);
  }
}

// ============ PROCESAR MENSAJE ============
void processMessage(String msg) {
  msg.trim();
  if (msg.length() < 5) return;
  
  StaticJsonDocument<512> doc;
  DeserializationError err = deserializeJson(doc, msg);
  
  if (err) {
    Serial.println("{\"error\":\"json_parse\"}");
    return;
  }
  
  const char* type = doc["type"] | "unknown";
  currentData.type = String(type);
  
  if (strcmp(type, "card") == 0) {
    currentData.cardCode  = doc["c"] | "--";
    currentData.cardIndex = doc["i"] | 0;
    currentData.mode      = doc["m"] | "ciudad";
    currentData.nombre    = doc["n"] | "--";
    currentData.subInfo   = doc["mo"] | doc["a"] | "";
    currentData.lat       = doc["la"] | 0.0f;
    currentData.lng       = doc["lo"] | 0.0f;
    currentData.hasData   = true;
    lastUpdateTime = millis();
    Serial.print("{\"ack\":\"ok\",\"c\":\"");
    Serial.print(currentData.cardCode);
    Serial.println("\"}");
    
  } else if (strcmp(type, "book") == 0) {
    currentData.bookText  = doc["txt"] | doc["url"] | "Texto recibido";
    currentData.hasData   = true;
    lastUpdateTime = millis();
    Serial.println("{\"ack\":\"ok\",\"type\":\"book\"}");
  }
  
  screenNeedsUpdate = true;
}

// ============ RENDER ============
void renderScreen() {
  tft->fillScreen(COL_BG);
  
  if (!currentData.hasData) {
    showIdle();
    return;
  }
  
  if (currentData.type == "card") {
    renderCard();
  } else {
    renderBook();
  }
}

// ============ RENDER CARTA (240x240) ============
void renderCard() {
  String code = currentData.cardCode;
  char suit = code.length() > 0 ? code[code.length()-1] : 'S';
  bool isRed = (suit == 'H' || suit == 'D');
  uint32_t suitColor = isRed ? COL_RED : COL_WHITE;
  String value = code.substring(0, code.length() - 1);
  
  // Índice - esquina sup izq
  tft->setTextFont(2);
  tft->setTextSize(1);
  tft->setTextColor(COL_DIMGRAY, COL_BG);
  tft->setCursor(MARGIN, MARGIN);
  tft->print("#"); tft->print(currentData.cardIndex);
  
  // Código de carta grande
  tft->setTextFont(7);
  tft->setTextSize(1);
  tft->setTextColor(suitColor, COL_BG);
  
  // Valor centrado
  int16_t tw = tft->textWidth(value);
  tft->setCursor(CENTER_X - tw/2 - 10, 20);
  tft->print(value);
  
  // Símbolo palo
  tft->setTextFont(4);
  tft->setTextSize(1);
  tft->setTextColor(suitColor, COL_BG);
  tft->setCursor(CENTER_X + 18, 35);
  tft->print(getSuitChar(suit));
  
  // Línea
  tft->drawLine(MARGIN, 80, SCREEN_W-MARGIN, 80, COL_DIMGRAY);
  
  // Badge modo
  drawModeBadge(currentData.mode);
  
  int y = 115;
  
  if (currentData.mode == "ciudad" || currentData.mode == "pais" || currentData.mode == "provincia") {
    // Nombre principal
    tft->setTextFont(4);
    tft->setTextSize(1);
    tft->setTextColor(COL_WHITE, COL_BG);
    drawCenteredStr(currentData.nombre, y);
    y += 42;
    
    if (currentData.mode == "pais" && currentData.subInfo.length() > 0) {
      tft->setTextFont(2);
      tft->setTextColor(COL_GRAY, COL_BG);
      drawCenteredStr(currentData.subInfo, y);
      y += 28;
    }
    
    // Coordenadas
    if (currentData.lat != 0 || currentData.lng != 0) {
      tft->setTextFont(2);
      tft->setTextSize(1);
      tft->setTextColor(COL_DIMGRAY, COL_BG);
      String coords = formatCoord(currentData.lat) + " / " + formatCoord(currentData.lng);
      drawCenteredStr(coords, SCREEN_H - 30);
    }
    
  } else if (currentData.mode == "pelicula") {
    tft->setTextFont(4);
    tft->setTextColor(COL_WHITE, COL_BG);
    drawCenteredStr(currentData.nombre, y);
    y += 42;
    tft->setTextFont(2);
    tft->setTextColor(COL_GOLD, COL_BG);
    drawCenteredStr(currentData.subInfo, y);
  }
  
  // Punto conexión
  drawStatusDot();
}

// ============ RENDER LIBRO ============
void renderBook() {
  tft->setTextFont(4);
  tft->setTextSize(1);
  tft->setTextColor(COL_GOLD, COL_BG);
  drawCenteredStr("LIBRO BLANCO", 20);
  
  tft->drawLine(MARGIN, 55, SCREEN_W-MARGIN, 55, COL_DIMGRAY);
  
  tft->setTextFont(2);
  tft->setTextSize(1);
  tft->setTextColor(COL_WHITE, COL_BG);
  tft->setTextWrap(true);
  tft->setCursor(MARGIN, 65);
  
  String content = currentData.bookText.substring(0, 200);
  tft->print(content);
  
  drawStatusDot();
}

// ============ SPLASH ============
void showSplash() {
  tft->fillScreen(COL_BG);
  tft->setTextFont(7);
  tft->setTextSize(1);
  tft->setTextColor(COL_GOLD, COL_BG);
  int w = tft->textWidth("SPC");
  tft->setCursor(CENTER_X - w/2, 75);
  tft->print("SPC");
  
  tft->setTextFont(2);
  tft->setTextColor(COL_GRAY, COL_BG);
  drawCenteredStr("SISTEMA PROFESIONAL", 165);
  drawCenteredStr("DE CONEXION", 185);
}

// ============ IDLE ============
void showIdle() {
  tft->fillScreen(COL_BG);
  tft->setTextFont(7);
  tft->setTextColor(0x2104, COL_BG);
  tft->setCursor(90, 80);
  tft->print("?");
  
  tft->setTextFont(2);
  tft->setTextColor(COL_DIMGRAY, COL_BG);
  drawCenteredStr("Esperando...", 175);
  drawStatusDot();
}

// ============ HELPERS ============
void drawCenteredStr(String s, int y) {
  int16_t tw = tft->textWidth(s);
  if (tw > SCREEN_W - MARGIN*2) {
    // Truncar si es muy largo
    while (tft->textWidth(s + "...") > SCREEN_W - MARGIN*2 && s.length() > 3) {
      s = s.substring(0, s.length()-1);
    }
    s += "..";
  }
  tw = tft->textWidth(s);
  tft->setCursor(CENTER_X - tw/2, y);
  tft->print(s);
}

void drawModeBadge(String mode) {
  String label = getModeLabel(mode);
  tft->setTextFont(1);
  tft->setTextSize(1);
  tft->setTextColor(COL_GOLD, COL_BG);
  int tw = tft->textWidth(label);
  int bx = CENTER_X - tw/2 - 8;
  tft->fillRoundRect(bx, 86, tw + 16, 18, 4, 0x0821);
  tft->drawRoundRect(bx, 86, tw + 16, 18, 4, COL_GOLD);
  tft->setCursor(CENTER_X - tw/2, 89);
  tft->print(label);
}

void drawStatusDot() {
  bool isRecent = (millis() - lastUpdateTime < 30000);
  uint32_t color = isRecent ? COL_GREEN : COL_DIMGRAY;
  tft->fillCircle(SCREEN_W - MARGIN - 4, MARGIN + 4, 4, color);
}

String getSuitChar(char suit) {
  switch (suit) {
    case 'S': return "S";   // ♠ (puede no renderizar en fuente básica)
    case 'H': return "H";   // ♥
    case 'C': return "C";   // ♣
    case 'D': return "D";   // ♦
    default:  return "?";
  }
}

String getModeLabel(String mode) {
  if (mode == "ciudad")    return "CIUDAD";
  if (mode == "pais")      return "PAIS";
  if (mode == "provincia") return "PROVINCIA";
  if (mode == "pelicula")  return "PELICULA";
  return mode;
}

String formatCoord(float val) {
  char buf[10];
  snprintf(buf, sizeof(buf), "%.2f", val);
  return String(buf);
}
