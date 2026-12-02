/* Course IQ language support. The app is written in English; t('text') swaps
   in Spanish when the phone is set to Español. Names, notes and anything staff
   typed stay as typed. The server is told with X-Lang so AI answers come back
   in the same language. */
(function () {
  var KEY = 'ciq_lang';
  var LANG = 'en';
  try { LANG = localStorage.getItem(KEY) || ''; } catch (e) {}
  if (!LANG) LANG = String(navigator.language || '').slice(0, 2) === 'es' ? 'es' : 'en';
  window.LANG = LANG;
  document.documentElement.lang = LANG;

  var ES = {
    'Home': 'Inicio', 'Map': 'Mapa', 'Holes': 'Hoyos', 'Moisture': 'Humedad', 'Crew': 'Equipo', 'Spray': 'Aplicaciones', 'Fleet': 'Maquinaria', 'Course': 'Campo', 'More': 'Más',
    'Sign in': 'Iniciar sesión', 'Email': 'Correo', 'Password': 'Contraseña', 'Create account': 'Crear cuenta', 'Name': 'Nombre',
    'Sign out': 'Cerrar sesión', 'Language': 'Idioma', 'Save': 'Guardar', 'Cancel': 'Cancelar', 'Delete': 'Borrar', 'Edit': 'Editar',
    'Add': 'Agregar', 'Close': 'Cerrar', 'Done': 'Terminado', 'Start': 'Empezar', 'Finish': 'Terminar', 'Skip': 'Saltar',
    'Today': 'Hoy', 'Tomorrow': 'Mañana', 'Yesterday': 'Ayer', 'Notes': 'Notas', 'Area': 'Área', 'Areas': 'Áreas', 'Job': 'Trabajo',
    'Jobs': 'Trabajos', 'Machine': 'Máquina', 'Equipment': 'Equipo', 'Status': 'Estado', 'Hours': 'Horas', 'Date': 'Fecha',
    'My jobs today': 'Mis trabajos de hoy', 'No jobs assigned to you yet.': 'Todavía no tienes trabajos asignados.',
    'Your login is not linked to a crew member. Ask the superintendent.': 'Tu cuenta no está ligada a un empleado. Pregunta al superintendente.',
    'Working': 'Trabajando', 'Assigned': 'Asignado', 'Skipped': 'Saltado',
    'Report a problem': 'Reportar un problema', 'What is wrong?': '¿Qué está mal?', 'Details': 'Detalles', 'Priority': 'Prioridad',
    'Down, cannot use': 'Parado, no se puede usar', 'High': 'Alta', 'Normal': 'Normal', 'Low': 'Baja', 'Send': 'Enviar',
    'Photo': 'Foto', 'Take or pick a photo': 'Tomar o escoger foto', 'Hour meter': 'Horómetro', 'Enter hours': 'Anotar horas',
    'Hole locations': 'Posición de hoyos', 'Tee markers': 'Marcas de tee', 'Mow pattern': 'Patrón de corte',
    'Ready': 'Listo', 'Down': 'Parado', 'Limited': 'Limitado', 'Repairs': 'Reparaciones', 'Service due': 'Servicio pendiente',
    'Readings': 'Lecturas', 'Green speed': 'Velocidad de green', 'Soil moisture': 'Humedad del suelo', 'Clippings': 'Recortes',
    'Firmness': 'Firmeza', 'Soil temp': 'Temp. del suelo', 'Weather': 'Clima', 'Rain': 'Lluvia', 'Wind': 'Viento',
    'Course notes': 'Notas del campo', 'New note': 'Nueva nota', 'Title': 'Título', 'Disease': 'Enfermedad', 'Insect': 'Insecto',
    'Weed': 'Maleza', 'Wet spot': 'Área mojada', 'Dry spot': 'Área seca', 'Irrigation': 'Riego', 'Damage': 'Daño', 'Note': 'Nota',
    'Use my location': 'Usar mi ubicación', 'Diagnose with AI': 'Diagnosticar con IA', 'Hole': 'Hoyo', 'Head': 'Aspersor',
    'Irrigation problem': 'Problema de riego', 'Ask Course IQ': 'Preguntar a Course IQ', 'Ask': 'Preguntar',
    'Good spray day': 'Buen día para aplicar', 'Poor spray day': 'Mal día para aplicar', 'Fair': 'Regular',
    'Re-entry': 'Reingreso', 'Do not enter until': 'No entrar hasta', 'Morning': 'Mañana', 'Board': 'Pizarra',
    'Loading…': 'Cargando…', 'Saved': 'Guardado', 'Something went wrong': 'Algo salió mal', 'Search': 'Buscar',
    'Clock in / out': 'Entrada / salida', 'Enter your PIN': 'Escribe tu PIN', 'Clocked in': 'Entrada registrada', 'Clocked out': 'Salida registrada',
    'Change password': 'Cambiar contraseña', 'Account': 'Cuenta', 'Reports': 'Reportes', 'Settings': 'Configuración',
    'Conditions': 'Condiciones', 'Carts': 'Carritos', 'Open': 'Abierto', 'Closed': 'Cerrado', 'Delayed': 'Retrasado',
    'Cart path only': 'Solo camino', '90 degree': '90 grados', 'Full': 'Libre', 'No carts': 'Sin carritos',
    'Grind / backlap': 'Afilado / backlap', 'Service history': 'Historial de servicio', 'Problem reported': 'Problema reportado',
    'Pick a machine': 'Escoge una máquina', 'Pick an area': 'Escoge un área', 'Optional': 'Opcional', 'Value': 'Valor',
    'Add reading': 'Agregar lectura', 'Spot': 'Lugar', 'Everything for today': 'Todo para hoy', 'Open repairs': 'Reparaciones abiertas'
  };
  window.t = function (s) { return LANG === 'es' && ES[s] ? ES[s] : s; };
  window.setLang = function (l) { try { localStorage.setItem(KEY, l); } catch (e) {} location.reload(); };

  var _fetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (/^\/(api|print)\//.test(url)) {
      init = init || {};
      init.headers = Object.assign({}, init.headers || {}, { 'X-Lang': LANG });
    }
    return _fetch(input, init);
  };
})();
