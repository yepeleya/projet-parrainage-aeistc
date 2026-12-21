import React from 'react';
import ParrainageApp from './components/ParrainageApp';
import { Toaster } from 'react-hot-toast';
import './App.css';

const App = () => {
    return (
        <div className="App">
            <ParrainageApp />
            <Toaster 
                position="top-center"
                toastOptions={{
                    duration: 4000,
                    style: {
                        background: '#111827',
                        color: '#fff',
                        borderRadius: '12px',
                        fontSize: '14px'
                    }
                }}
            />
        </div>
    );
};

export default App;
