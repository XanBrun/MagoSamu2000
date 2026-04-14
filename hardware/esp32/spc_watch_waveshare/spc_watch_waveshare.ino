/**
 * SPC – Sistema Profesional de Conexión
 * Dispositivo: Waveshare ESP32-S3 2.06" AMOLED Touch Watch
 * Display:     410x502 AMOLED, controlador RM67162
 *
 * Librería: TFT_eSPI o LovyanGFX (configurar para AMOLED 410x502)
 * Dependencias:
 *   - ArduinoJson (v6+)
 *   - LovyanGFX o TFT_eSPI
 *
 * Comunicación: Serial (USB) con Raspberry Pi
 * Protocolo: JSON newline-delimited
 *
 * Formato recibido:
 *   {"type":"card","c":"4H","i":17,"m":"ciudad","n":"Sydney","la":-33.87,"lo":151.21}
 *   {"type":"card","c":"4H","i":17,"m":"pais","n":"Australia","mo":"Ópera de Sídney","la":-33.86,"lo":151.22}
 *   {"type":"card","c":"4H","i":17,"m":"pelicula","n":"Gladiator","a":"Russell Crowe"}
 *   {"type":"card","c":"4H","i":17,"m":"provincia","n":"Sevilla"}
 *   {"type":"book","txt":"Texto recibido..."}
 *   {"type":"book","url":"https://..."}
 */

#include <Arduino.h>
#include <ArduinoJson.h>

// ============ DISPLAY CONFIG ============
// Descomentar la librería que uses:
// Opción A: LovyanGFX (recomendado para AMOLED)
#include <LovyanGFX.hpp>

// Opción B: TFT_eSPI
// #include <TFT_eSPI.h>

// ============ PANTALLA WAVESHARE AMOLED 2.06" ============
// Resolución: 410 x 502 px
// Controlador: RM67162

// === CONFIGURACIÓN LOVYANGFX PARA WAVESHARE ESP32-S3 AMOLED ===
class LGFX : public lgfx::LGFX_Device {
  lgfx::Panel_RM67162 _panel_instance;
  lgfx::Bus_QSPI _bus_instance;
  lgfx::Touch_CST816S _touch_instance;

public:
  LGFX(void) {
    { // Bus QSPI
      auto cfg = _bus_instance.config();
      cfg.spi_host = SPI2_HOST;
      cfg.spi_mode = 0;
      cfg.freq_write = 80000000;
      cfg.pin_sclk = 47;
      cfg.pin_mosi = 18;
      cfg.pin_miso = -1;
      cfg.pin_dc   = 7;
      _bus_instance.config(cfg);
      _panel_instance.setBus(&_bus_instance);
    }
    { // Panel
      auto cfg = _panel_instance.config();
      cfg.pin_cs   = 6;
      cfg.pin_rst  = 17;
      cfg.pin_busy = -1;
      cfg.panel_width  = 410;
      cfg.panel_height = 502;
      cfg.offset_x     = 0;
      cfg.offset_y     = 0;
      cfg.offset_rotation = 0;
      cfg.dummy_read_pixel = 8;
      cfg.dummy_read_bits  = 1;
      cfg.readable    = false;
      cfg.invert      = false;
      cfg.rgb_order   = false;
      cfg.dlen_16bit  = true;
      cfg.bus_shared  = false;
      _panel_instance.config(cfg);
    }
    { // Touch CST816S
      auto cfg = _touch_instance.config();
      cfg.x_min      = 0;
      cfg.x_max      = 410;
      cfg.y_min      = 0;
      cfg.y_max      = 502;
      cfg.pin_int    = 21;
      cfg.pin_rst    = 16;
      cfg.i2c_port   = 0;
      cfg.i2c_addr   = 0x15;
      cfg.pin_sda    = 4;
      cfg.pin_scl    = 48;
      cfg.freq       = 400000;
      _touch_instance.config(cfg);
      _panel_instance.setTouch(&_touch_instance);
    }
    setPanel(&_panel_instance);
  }
};

static LGFX display;

// ============ COLORES ============
#define COL_BG       0x0000   // Negro puro
#define COL_CARD     0xFCA0   // Dorado (accent)
#define COL_WHITE    0xFFFF   // Blanco
#define COL_GRAY     0x8410   // Gris medio
#define COL_RED      0xF800   // Rojo (corazones/diamantes)
#define COL_GREEN    0x07E0   // Verde (estado OK)
#define COL_DIMGRAY  0x4208   // Gris oscuro
#define COL_ORANGE   0xFC60   // Naranja

// ============ DIMENSIONES ============
#define SCREEN_W  410
#define SCREEN_H  502
#define MARGIN    20
#define CENTER_X  (SCREEN_W / 2)

// ============ ESTADO ============
struct CardData {
  String type;          // "card" o "book"
  String cardCode;      // "4H", "AS", etc.
  int    cardIndex;     // 1-52
  String mode;          // "ciudad","pais","provincia","pelicula"
  String nombre;        // nombre principal
  String subInfo;       // monumento, actor, etc.
  float  lat;
  float  lng;
  String bookText;
  String bookUrl;
  bool   hasData;
};

CardData currentData;
String serialBuffer = "";
bool screenNeedsUpdate = false;
unsigned long lastUpdateTime = 0;
unsigned long lastPingTime = 0;
bool connected = false;

// ============ SETUP ============
void setup() {
  Serial.begin(115200);
  
  // Inicializar display
  display.init();
  display.setRotation(0);
  display.setBrightness(200);
  display.fillScreen(COL_BG);
  
  // Pantalla de inicio
  showSplash();
  delay(2000);
  
  showIdle();
  
  currentData.hasData = false;
  screenNeedsUpdate = false;
  
  Serial.println("{\"status\":\"ready\",\"device\":\"waveshare-amoled\"}");
}

// ============ LOOP ============
void loop() {
  // Leer Serial
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n') {
      if (serialBuffer.length() > 2) {
        processMessage(serialBuffer);
      }
      serialBuffer = "";
    } else if (c != '\r') {
      serialBuffer += c;
      if (serialBuffer.length() > 512) serialBuffer = ""; // overflow protection
    }
  }
  
  // Actualizar pantalla si hay cambios
  if (screenNeedsUpdate) {
    screenNeedsUpdate = false;
    renderScreen();
  }
  
  // Ping cada 10s para indicar que está vivo
  unsigned long now = millis();
  if (now - lastPingTime > 10000) {
    lastPingTime = now;
    Serial.println("{\"status\":\"alive\"}");
  }
  
  delay(10);
}

// ============ PROCESAR MENSAJE ============
void processMessage(String msg) {
  msg.trim();
  
  StaticJsonDocument<512> doc;
  DeserializationError err = deserializeJson(doc, msg);
  
  if (err) {
    Serial.print("{\"error\":\"json\",\"msg\":\"");
    Serial.print(err.c_str());
    Serial.println("\"}");
    return;
  }
  
  const char* type = doc["type"] | "unknown";
  currentData.type = String(type);
  
  if (strcmp(type, "card") == 0) {
    currentData.cardCode  = doc["c"] | "--";
    currentData.cardIndex = doc["i"] | 0;
    currentData.mode      = doc["m"] | "ciudad";
    currentData.nombre    = doc["n"] | "--";
    currentData.subInfo   = doc["mo"] | doc["a"] | "";  // monumento o actor
    currentData.lat       = doc["la"] | 0.0f;
    currentData.lng       = doc["lo"] | 0.0f;
    
    // Provincia
    if (currentData.mode == "provincia") {
      currentData.nombre = doc["n"] | "--";
    }
    
    currentData.hasData = true;
    connected = true;
    lastUpdateTime = millis();
    
    Serial.print("{\"ack\":\"ok\",\"c\":\"");
    Serial.print(currentData.cardCode);
    Serial.println("\"}");
    
  } else if (strcmp(type, "book") == 0) {
    currentData.bookText = doc["txt"] | "";
    currentData.bookUrl  = doc["url"] | "";
    currentData.hasData = true;
    connected = true;
    lastUpdateTime = millis();
    Serial.println("{\"ack\":\"ok\",\"type\":\"book\"}");
  }
  
  screenNeedsUpdate = true;
}

// ============ RENDER PANTALLA ============
void renderScreen() {
  display.fillScreen(COL_BG);
  
  if (!currentData.hasData) {
    showIdle();
    return;
  }
  
  if (currentData.type == "card") {
    renderCard();
  } else if (currentData.type == "book") {
    renderBook();
  }
}

// ============ RENDER CARTA ============
void renderCard() {
  // Detectar color del palo
  String code = currentData.cardCode;
  char suit = code.length() > 0 ? code[code.length()-1] : 'S';
  bool isRed = (suit == 'H' || suit == 'D');
  uint32_t suitColor = isRed ? COL_RED : COL_WHITE;
  String suitSymbol = getSuitSymbol(suit);
  String value = code.substring(0, code.length()-1);
  
  // ---- ZONA SUPERIOR: Código de carta ----
  int y = MARGIN;
  
  // Fondo degradado superior (simulado con rectángulo)
  display.fillRect(0, 0, SCREEN_W, 160, display.color565(12, 12, 20));
  
  // Número de carta (índice) - pequeño arriba izq
  display.setTextColor(COL_DIMGRAY);
  display.setTextSize(1);
  display.setFont(&fonts::Font2);
  display.drawString(String(currentData.cardIndex), MARGIN, MARGIN + 5);
  
  // Código de carta grande central
  display.setTextColor(isRed ? COL_RED : COL_CARD);
  
  // Valor
  display.setFont(&fonts::Font7);  // Fuente grande
  display.setTextSize(2);
  int codeW = display.textWidth(value);
  display.drawString(value, CENTER_X - codeW/2 - 15, y + 20);
  
  // Símbolo del palo
  display.setTextSize(1.8);
  display.setFont(&fonts::Font6);
  display.drawString(suitSymbol, CENTER_X + 20, y + 30);
  
  // Línea separadora
  y = 155;
  display.drawLine(MARGIN, y, SCREEN_W - MARGIN, y, COL_DIMGRAY);
  
  // ---- BADGE DE MODO ----
  y = 170;
  String modeLabel = getModeLabel(currentData.mode);
  drawBadge(CENTER_X, y, modeLabel, COL_CARD);
  
  // ---- CONTENIDO PRINCIPAL ----
  y = 215;
  
  if (currentData.mode == "ciudad" || currentData.mode == "pais" || currentData.mode == "provincia") {
    // Nombre principal grande
    display.setFont(&fonts::Font4);
    display.setTextSize(2);
    display.setTextColor(COL_WHITE);
    
    String nombre = currentData.nombre;
    drawCenteredText(nombre, y, COL_WHITE, 2);
    y += 70;
    
    if (currentData.mode == "pais" && currentData.subInfo.length() > 0) {
      // Monumento
      drawCenteredText(currentData.subInfo, y, COL_GRAY, 1);
      y += 45;
    }
    
    // Coordenadas
    if (currentData.lat != 0 || currentData.lng != 0) {
      String coords = formatCoord(currentData.lat) + " / " + formatCoord(currentData.lng);
      y = SCREEN_H - 100;
      drawCoords(coords, y);
    }
    
  } else if (currentData.mode == "pelicula") {
    // Película
    display.setFont(&fonts::Font4);
    display.setTextSize(1.8);
    drawCenteredText(currentData.nombre, y, COL_WHITE, 1.8);
    y += 60;
    
    // Actor
    if (currentData.subInfo.length() > 0) {
      drawCenteredText(currentData.subInfo, y, COL_CARD, 1.2);
    }
  }
  
  // ---- INDICADOR CONEXIÓN ----
  drawConnectionDot();
  
  // ---- TIMESTAMP ----
  drawTimestamp();
}

// ============ RENDER LIBRO ============
void renderBook() {
  int y = MARGIN;
  
  // Header
  display.fillRect(0, 0, SCREEN_W, 80, display.color565(12, 12, 20));
  drawCenteredText("LIBRO BLANCO", y + 10, COL_CARD, 1.5);
  
  y = 100;
  display.drawLine(MARGIN, y, SCREEN_W - MARGIN, y, COL_DIMGRAY);
  y += 20;
  
  String content = "";
  if (currentData.bookText.length() > 0) {
    content = currentData.bookText;
  } else if (currentData.bookUrl.length() > 0) {
    content = "URL:\n" + currentData.bookUrl;
  }
  
  // Texto (wrapping automático)
  display.setFont(&fonts::Font2);
  display.setTextSize(1.4);
  display.setTextColor(COL_WHITE);
  display.setTextWrap(true);
  
  // Dividir en líneas
  display.drawString(content.substring(0, 200), MARGIN, y, SCREEN_W - MARGIN*2);
  
  drawConnectionDot();
  drawTimestamp();
}

// ============ SPLASH SCREEN ============
void showSplash() {
  display.fillScreen(COL_BG);
  
  // Título
  display.setFont(&fonts::Font7);
  display.setTextSize(3);
  display.setTextColor(COL_CARD);
  int w = display.textWidth("SPC");
  display.drawString("SPC", (SCREEN_W - w) / 2, 160);
  
  // Subtítulo
  display.setFont(&fonts::Font2);
  display.setTextSize(1);
  display.setTextColor(COL_GRAY);
  String sub = "SISTEMA PROFESIONAL";
  int sw = display.textWidth(sub);
  display.drawString(sub, (SCREEN_W - sw) / 2, 260);
  
  sub = "DE CONEXION";
  sw = display.textWidth(sub);
  display.drawString(sub, (SCREEN_W - sw) / 2, 285);
  
  // Versión
  display.setTextColor(COL_DIMGRAY);
  sub = "v1.0";
  sw = display.textWidth(sub);
  display.drawString(sub, (SCREEN_W - sw) / 2, 380);
}

// ============ IDLE SCREEN ============
void showIdle() {
  display.fillScreen(COL_BG);
  
  // Icono central
  display.setFont(&fonts::Font7);
  display.setTextSize(2.5);
  display.setTextColor(display.color565(40, 40, 60));
  String card = "🎴";
  display.drawString("?", CENTER_X - 30, 160);
  
  display.setFont(&fonts::Font4);
  display.setTextSize(1);
  display.setTextColor(COL_DIMGRAY);
  String msg = "Esperando...";
  int w = display.textWidth(msg);
  display.drawString(msg, (SCREEN_W - w) / 2, 300);
  
  drawConnectionDot();
}

// ============ HELPERS UI ============
void drawCenteredText(String text, int y, uint32_t color, float size) {
  display.setFont(&fonts::Font4);
  display.setTextSize(size);
  display.setTextColor(color);
  int w = display.textWidth(text);
  // Si el texto es muy ancho, reducir
  if (w > SCREEN_W - MARGIN*2) {
    size *= 0.7;
    display.setTextSize(size);
    w = display.textWidth(text);
  }
  display.drawString(text, (SCREEN_W - w) / 2, y);
}

void drawBadge(int cx, int y, String text, uint32_t color) {
  display.setFont(&fonts::Font2);
  display.setTextSize(1);
  int tw = display.textWidth(text);
  int bw = tw + 20;
  int bh = 28;
  int bx = cx - bw/2;
  
  // Fondo badge
  display.fillRoundRect(bx, y, bw, bh, 6, display.color565(30, 25, 10));
  // Borde
  display.drawRoundRect(bx, y, bw, bh, 6, color);
  // Texto
  display.setTextColor(color);
  display.drawString(text, bx + 10, y + 6);
}

void drawCoords(String coords, int y) {
  display.setFont(&fonts::Font2);
  display.setTextSize(1);
  display.setTextColor(COL_DIMGRAY);
  int w = display.textWidth(coords);
  display.drawString(coords, (SCREEN_W - w) / 2, y);
}

void drawConnectionDot() {
  bool isConnected = (millis() - lastUpdateTime < 30000);
  uint32_t dotColor = isConnected ? COL_GREEN : COL_DIMGRAY;
  display.fillCircle(SCREEN_W - MARGIN - 5, MARGIN + 5, 5, dotColor);
}

void drawTimestamp() {
  unsigned long age = (millis() - lastUpdateTime) / 1000;
  String ageStr = "";
  if (age < 60) ageStr = String(age) + "s";
  else ageStr = String(age/60) + "m";
  
  display.setFont(&fonts::Font2);
  display.setTextSize(0.9);
  display.setTextColor(COL_DIMGRAY);
  display.drawString(ageStr, SCREEN_W - MARGIN - 35, SCREEN_H - MARGIN - 15);
}

// ============ UTILS ============
String getSuitSymbol(char suit) {
  switch (suit) {
    case 'S': return "\xE2\x99\xA0";  // ♠
    case 'H': return "\xE2\x99\xA5";  // ♥
    case 'C': return "\xE2\x99\xA3";  // ♣
    case 'D': return "\xE2\x99\xA6";  // ♦
    default:  return "?";
  }
}

String getModeLabel(String mode) {
  if (mode == "ciudad")    return "CIUDAD";
  if (mode == "pais")      return "PAIS";
  if (mode == "provincia") return "PROVINCIA";
  if (mode == "pelicula")  return "PELICULA";
  return mode.toUpperCase();
}

String formatCoord(float val) {
  if (val == 0.0f) return "0";
  char buf[10];
  snprintf(buf, sizeof(buf), "%.2f", val);
  return String(buf);
}
