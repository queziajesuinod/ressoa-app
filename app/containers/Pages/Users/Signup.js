import React from 'react';
import PropTypes from 'prop-types';
import { Helmet } from 'react-helmet';
import { useHistory } from 'react-router-dom';
import { SubmissionError } from 'redux-form';
import brand from 'dan-api/dummy/brand';
import { RegisterForm } from 'dan-components';
import useStyles from 'dan-components/Forms/user-jss';
import dummyContents from 'dan-api/dummy/dummyContents';
import { apiBase, persistSession } from '../../../utils/authSession';

function Signup({ setIsAuthenticated = () => {} }) {
  const { classes } = useStyles();
  const history = useHistory();

  const submitForm = async (values) => {
    if (values.password !== values.passwordConfirm) {
      throw new SubmissionError({ passwordConfirm: 'As senhas não conferem.' });
    }
    let response;
    try {
      response = await fetch(`${apiBase()}/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: values.email,
          password: values.password,
          name: values.name,
          tenantName: values.name, // v1: usa o nome como nome do contrato
        }),
      });
    } catch (networkError) {
      throw new SubmissionError({ _error: 'Não foi possível conectar ao servidor.' });
    }

    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new SubmissionError({ _error: body.error || 'Não foi possível criar a conta.' });
    }

    const data = await response.json();
    persistSession(data);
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
  };

  return (
    <div className={classes.root}>
      <Helmet>
        <title>{`${brand.name} - Criar contrato`}</title>
        <meta name="description" content={brand.desc} />
      </Helmet>
      <div className={classes.container}>
        <div className={classes.userFormWrap}>
          <RegisterForm onSubmit={(values) => submitForm(values)} />
        </div>
      </div>
    </div>
  );
}

Signup.propTypes = {
  setIsAuthenticated: PropTypes.func,
};

export default Signup;
