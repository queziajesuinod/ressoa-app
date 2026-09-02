import React, { useContext, useState, useEffect } from 'react';
import PropTypes from 'prop-types';
import { Switch, Route, Redirect } from 'react-router-dom';
import dummyContents from 'dan-api/dummy/dummyContents';
import Dashboard from '../Templates/Dashboard';
import { ThemeContext } from './ThemeWrapper';
import Login from '../Pages/Users/Login';
import Signup from '../Pages/Users/Signup';
import WelcomePage from '../Pages/Welcome/WelcomePage';
import Configuracoes from '../Pages/Configuracoes';
import Canais from '../Pages/Canais';
import Videos from '../Pages/Videos';
import ClipEditor from '../Pages/Videos/ClipEditor';
import ClipsPage from '../Pages/Videos/ClipsPage';
import AnalysisPage from '../Pages/Videos/AnalysisPage';
import Cortes from '../Pages/Cortes';
import Transcricoes from '../Pages/Transcricoes';
import TranscriptDetail from '../Pages/Transcricoes/TranscriptDetail';
import ProtectedRoute from '../../routes/ProtectedRoute';
import { isStoredTokenValid, handleUnauthorized } from '../../utils/authSession';

// Restaura dados do usuario salvos ao recarregar a pagina
const storedUserRaw = localStorage.getItem('user');
if (storedUserRaw) {
  try {
    const storedUser = JSON.parse(storedUserRaw);
    if (storedUser) dummyContents.user = storedUser;
  } catch (e) { /* ignora JSON invalido */ }
}

function Application({ history }) {
  const changeMode = useContext(ThemeContext);

  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    const storedAuth = localStorage.getItem('isAuthenticated') === 'true';
    return storedAuth || isStoredTokenValid();
  });

  useEffect(() => {
    const tokenIsValid = isStoredTokenValid();
    localStorage.setItem('isAuthenticated', (isAuthenticated || tokenIsValid).toString());
  }, [isAuthenticated]);

  // Verifica token a cada 30s e forca logout se expirar
  useEffect(() => {
    const interval = setInterval(() => {
      if (!isStoredTokenValid()) handleUnauthorized();
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  return (
    <Switch>
      {/* Rotas publicas */}
      <Route exact path="/login" render={(routeProps) => <Login {...routeProps} setIsAuthenticated={setIsAuthenticated} />} />
      <Route exact path="/cadastro" render={(routeProps) => <Signup {...routeProps} setIsAuthenticated={setIsAuthenticated} />} />

      {/* Rotas privadas com dashboard */}
      <Route path="/app">
        <Dashboard history={history} changeMode={changeMode}>
          <Switch>
            <ProtectedRoute exact path="/app" component={WelcomePage} isAuthenticated={isAuthenticated} />
            <ProtectedRoute exact path="/app/canais" component={Canais} isAuthenticated={isAuthenticated} />
            <ProtectedRoute exact path="/app/canais/:channelId/videos" component={Videos} isAuthenticated={isAuthenticated} />
            <ProtectedRoute exact path="/app/videos/:videoId/analise" component={AnalysisPage} isAuthenticated={isAuthenticated} />
            <ProtectedRoute exact path="/app/videos/:videoId/recortes" component={ClipsPage} isAuthenticated={isAuthenticated} />
            <ProtectedRoute exact path="/app/recortes/:clipId/editor" component={ClipEditor} isAuthenticated={isAuthenticated} />
            <ProtectedRoute exact path="/app/videos" component={Transcricoes} isAuthenticated={isAuthenticated} />
            <ProtectedRoute exact path="/app/transcricoes/:id" component={TranscriptDetail} isAuthenticated={isAuthenticated} />
            <ProtectedRoute exact path="/app/cortes" component={Cortes} isAuthenticated={isAuthenticated} />
            <ProtectedRoute exact path="/app/configuracoes" component={Configuracoes} isAuthenticated={isAuthenticated} />
          </Switch>
        </Dashboard>
      </Route>

      {/* Redireciona tudo para login se nada bater */}
      <Redirect to="/login" />
    </Switch>
  );
}

Application.propTypes = {
  history: PropTypes.shape({ push: PropTypes.func }).isRequired,
};

export default Application;
