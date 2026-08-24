import React from 'react';
import PropTypes from 'prop-types';
import { Helmet } from 'react-helmet';
import { Link, useHistory } from 'react-router-dom';
import { SubmissionError } from 'redux-form';
import brand from 'dan-api/dummy/brand';
import { LoginForm } from 'dan-components';
import useStyles from 'dan-components/Forms/user-jss';
import dummyContents from 'dan-api/dummy/dummyContents';
import { apiBase, persistSession } from '../../../utils/authSession';

function Login({ setIsAuthenticated = () => {} }) {
  const { classes } = useStyles();
  const history = useHistory();

  const submitForm = async (values) => {
    let response;
    try {
      response = await fetch(`${apiBase()}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: values.email, password: values.password }),
      });
    } catch (networkError) {
      throw new SubmissionError({ _error: 'Não foi possível conectar ao servidor. Verifique sua internet.' });
    }

    if (!response.ok) {
      const msg = response.status >= 500
        ? 'Erro no servidor. Tente novamente em instantes.'
        : 'E-mail ou senha inválidos.';
      throw new SubmissionError({ _error: msg });
    }

    try {
      const data = await response.json();
      persistSession(data); // salva token + user + tenant
      dummyContents.user = {
        name: (data.user && (data.user.name || data.user.email)) || 'Usuário',
        id: (data.user && data.user.id) || 'user',
        title: (data.tenant && data.tenant.name) || 'Contrato',
        avatar: 'default-avatar.png',
        status: 'online',
        role: data.role,
      };
      setIsAuthenticated(true);
      history.push('/app');
    } catch (error) {
      if (error instanceof SubmissionError) throw error;
      throw new SubmissionError({ _error: 'Erro ao processar o login. Tente novamente.' });
    }
  };

  const title = `${brand.name} - Entrar`;

  return (
    <div className={classes.root}>
      <Helmet>
        <title>{title}</title>
        <meta name="description" content={brand.desc} />
      </Helmet>
      <div className={classes.container}>
        <div className={classes.userFormWrap}>
          <LoginForm onSubmit={(values) => submitForm(values)} />
          <div style={{ textAlign: 'center', marginTop: 16 }}>
            Não tem conta? <Link to="/cadastro">Criar contrato</Link>
          </div>
        </div>
      </div>
    </div>
  );
}

Login.propTypes = {
  setIsAuthenticated: PropTypes.func,
};

export default Login;
